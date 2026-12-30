import { createHash } from "node:crypto"
import { BlockList, isIP, isIPv6 } from "node:net"
import { Prisma } from "@prisma/client"
import { db } from "@/lib/db"

type Regra = { limite: number; janelaSeg: number; bloqueioSeg: number }

const MINUTO = 60

export const LIMITE_LOGIN: Regra = {
  limite: 5,
  janelaSeg: 15 * MINUTO,
  bloqueioSeg: 15 * MINUTO,
}
export const LIMITE_LOGIN_IP: Regra = { ...LIMITE_LOGIN, limite: 20 }
export const LIMITE_ENVIO_PUBLICO: Regra = {
  limite: 10,
  janelaSeg: 10 * MINUTO,
  bloqueioSeg: 10 * MINUTO,
}

/** Por IP nas páginas do líder: uma igreja inteira pode sair pelo mesmo IP. */
export const LIMITE_PUBLICO_IP: Regra = { ...LIMITE_ENVIO_PUBLICO, limite: 40 }

/**
 * O identificador vai em hash: é comum digitar a senha no campo de login, e ela
 * não pode ficar legível no banco.
 */
export function chaveLimite(
  escopo:
    | "login"
    | "login-ip"
    | "senha-atual"
    | "envio"
    | "pre-login"
    | "pedido"
    | "pedido-ip"
    | "acompanhamento",
  ...partes: string[]
): string {
  const hash = createHash("sha256").update(JSON.stringify(partes)).digest("hex")
  return `${escopo}:${hash}`
}

/** https://www.cloudflare.com/ips/ (conferido em 30/12/2026; muda raramente). */
const FAIXAS_DA_CLOUDFLARE = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
]

const cloudflare = new BlockList()
for (const faixa of FAIXAS_DA_CLOUDFLARE) {
  const [rede, bits] = faixa.split("/")
  cloudflare.addSubnet(rede, Number(bits), isIPv6(rede) ? "ipv6" : "ipv4")
}

function ehDaCloudflare(ip: string): boolean {
  return isIP(ip) !== 0 && cloudflare.check(ip, isIPv6(ip) ? "ipv6" : "ipv4")
}

/**
 * IP de quem fez a requisição.
 *
 * O último endereço do X-Forwarded-For é o único que o visitante não escolhe: é
 * o nosso proxy (Traefik ou Caddy) que anota quem se conectou nele. O
 * CF-Connecting-IP só vale quando essa conexão veio mesmo da Cloudflare; quem
 * fala direto com o servidor pode escrever ali o que quiser.
 */
export function obterIp(cabecalhos: Headers): string {
  const conexao = cabecalhos.get("x-forwarded-for")?.split(",").at(-1)?.trim()
  if (!conexao) return "desconhecido"
  const visitante = cabecalhos.get("cf-connecting-ip")?.trim()
  return visitante && ehDaCloudflare(conexao) ? visitante : conexao
}

/**
 * Conta uma tentativa e diz se ela pode seguir. Conta ANTES do trabalho, num
 * comando só: conferir primeiro e contar depois deixaria passar uma rajada de
 * requisições simultâneas. Quem acerta devolve com `zerarTentativas` ou
 * `devolverTentativa`.
 */
export async function consumirTentativa(
  chave: string,
  { limite, janelaSeg, bloqueioSeg }: Regra
): Promise<boolean> {
  // Bloqueio cumprido ou, sem bloqueio, janela vencida: recomeça do zero.
  const recomeca = Prisma.sql`
    COALESCE(t."bloqueadoAte", t."janelaInicio" + ${janelaSeg}::int * interval '1 second')
      <= EXCLUDED."janelaInicio"
  `
  const [linha] = await db.$queryRaw<{ contagem: number }[]>`
    INSERT INTO "LimiteTentativa" AS t ("chave", "contagem", "janelaInicio")
    VALUES (${chave}, 1, now() AT TIME ZONE 'UTC')
    ON CONFLICT ("chave") DO UPDATE SET
      "contagem" = CASE
        WHEN ${recomeca} THEN 1
        ELSE LEAST(t."contagem", ${limite}::int) + 1
      END,
      "janelaInicio" = CASE
        WHEN ${recomeca} THEN EXCLUDED."janelaInicio"
        ELSE t."janelaInicio"
      END,
      "bloqueadoAte" = CASE
        WHEN ${recomeca} THEN NULL
        WHEN t."bloqueadoAte" IS NULL AND t."contagem" + 1 >= ${limite}::int
          THEN EXCLUDED."janelaInicio" + ${bloqueioSeg}::int * interval '1 second'
        ELSE t."bloqueadoAte"
      END
    RETURNING "contagem"
  `
  return linha.contagem <= limite
}

export async function zerarTentativas(chave: string): Promise<void> {
  await db.limiteTentativa.deleteMany({ where: { chave } })
}

/** Desfaz uma tentativa que deu certo, sem apagar as falhas dos outros. */
export async function devolverTentativa(
  chave: string,
  { limite }: Regra
): Promise<void> {
  await db.$executeRaw`
    UPDATE "LimiteTentativa"
    SET "contagem" = GREATEST(LEAST("contagem", ${limite}::int) - 1, 0),
        "bloqueadoAte" = NULL
    WHERE "chave" = ${chave}
  `
}

/** Apaga contadores que já não valem nada, para a tabela não crescer sem fim. */
export async function limparTentativasAntigas(): Promise<void> {
  const ontem = new Date(Date.now() - 24 * 60 * MINUTO * 1000)
  await db.limiteTentativa.deleteMany({ where: { janelaInicio: { lt: ontem } } })
}
