import { createHash } from "node:crypto"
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

/**
 * IP de quem fez a requisição.
 *
 * ATENÇÃO: estes cabeçalhos só são confiáveis com a origem fechada para a
 * Cloudflare (firewall aceitando apenas os IPs dela). Quem alcança o servidor
 * direto pode inventar o valor e escapar do limite por IP; o limite por login
 * continua valendo.
 */
export function obterIp(cabecalhos: Headers): string {
  return (
    cabecalhos.get("cf-connecting-ip")?.trim() ||
    cabecalhos.get("x-forwarded-for")?.split(",")[0].trim() ||
    "desconhecido"
  )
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
