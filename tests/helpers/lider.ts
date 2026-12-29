import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose"
import { vi } from "vitest"
import { gravarLider, type Lider } from "@/lib/lider-identidade"
import type { PedidoDoLiderPayload } from "@/server/pedido-lider"
import { limparCookies } from "./cabecalhos"

export const CLIENTE = "teste-cliente.exemplo.test"

/** O mínimo para a área pública funcionar. O segredo só vive neste processo. */
export function configurarAreaPublica() {
  vi.stubEnv("AUTH_SECRET", "TESTE-segredo-que-so-existe-nos-testes")
  vi.stubEnv("GOOGLE_CLIENT_ID", CLIENTE)
  vi.stubEnv("PEDIDO_LOGIN_SIMULADO", "")
  vi.stubEnv("EMAIL_MODO", "")
  vi.stubEnv("AUTH_URL", "https://loja.exemplo.test")
  for (const nome of ["HOST", "PORT", "USER", "PASS", "FROM"]) {
    vi.stubEnv(`SMTP_${nome}`, "")
  }
}

export const lider = (n: number): Lider => ({
  sub: `10000000000000000000${n}`,
  nome: `TESTE Líder ${n}`,
  email: `teste-lider-${n}@exemplo.test`,
})

/** Navegador novo, já identificado com esta conta. */
export async function comoLider(quem: Lider) {
  limparCookies()
  await gravarLider(quem)
}

/** Um "Google" com chave própria: assina tokens sem rede. */
export async function criarEmissor() {
  const { publicKey, privateKey } = await generateKeyPair("RS256")
  const jwk = { ...(await exportJWK(publicKey)), kid: "teste", alg: "RS256" }
  const agora = () => Math.floor(Date.now() / 1000)
  return {
    chaves: createLocalJWKSet({ keys: [jwk] }),
    assinar: (conteudo: Record<string, unknown> = {}) =>
      new SignJWT({
        iss: "https://accounts.google.com",
        aud: CLIENTE,
        sub: lider(1).sub,
        email: lider(1).email,
        email_verified: true,
        name: lider(1).nome,
        nonce: "nonce-certo",
        iat: agora(),
        exp: agora() + 3600,
        ...conteudo,
      })
        .setProtectedHeader({ alg: "RS256", kid: "teste" })
        .sign(privateKey),
  }
}

export function pedido(
  dados: Pick<PedidoDoLiderPayload, "slug" | "congregacaoId" | "itens"> &
    Partial<PedidoDoLiderPayload>
): PedidoDoLiderPayload {
  return {
    versao: null,
    liderNome: "TESTE Líder",
    liderTelefone: "",
    formaPagamento: "PIX",
    observacoes: "",
    ...dados,
  }
}
