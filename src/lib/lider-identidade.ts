import { hkdfSync, randomBytes } from "node:crypto"
import {
  SignJWT,
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose"
import { cookies } from "next/headers"
import { z } from "zod"
import { umaLinha } from "@/lib/texto"

/**
 * Identidade do líder, que é gente de fora: só diz quem fez o pedido.
 *
 * Não cria `Usuario`, papel nem sessão do painel. Vive num cookie próprio, com
 * chave própria, enviado apenas para /solicitacao. `exigir` e `exigirNaAction`
 * não olham para ele, e aqui ninguém olha para a sessão do painel.
 */

export type Lider = { sub: string; nome: string; email: string }

const COOKIE_LIDER = "unistore-lider"
const COOKIE_NONCE = "unistore-lider-nonce"
const CAMINHO = "/solicitacao"
const DUAS_HORAS = 2 * 60 * 60
const DEZ_MINUTOS = 10 * 60
const EMISSOR = "unistore"
const PUBLICO = "pedido-do-lider"
/** Marca a identidade de mentira; em produção ela não vale nem assinada. */
const PREFIXO_SIMULADO = "simulado:"

const liderSchema = z.object({
  sub: z.string().min(1).max(255),
  nome: z.string().min(1).max(200),
  email: z.email().max(254),
})

/** Lido a cada uso: muda no servidor sem refazer o build. */
export function clienteGoogle(): string | null {
  return process.env.GOOGLE_CLIENT_ID?.trim() || null
}

/** Entrar sem Google, só na máquina de quem desenvolve. */
export function loginSimuladoAtivo(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.PEDIDO_LOGIN_SIMULADO === "1"
  )
}

/** Sem forma de identificar o líder, a página fecha: nunca vira anônima. */
export function identificacaoDisponivel(): boolean {
  return clienteGoogle() !== null || loginSimuladoAtivo()
}

let chavesDoGoogle: JWTVerifyGetKey | undefined
export function chavesPublicasDoGoogle(): JWTVerifyGetKey {
  chavesDoGoogle ??= createRemoteJWKSet(
    new URL("https://www.googleapis.com/oauth2/v3/certs")
  )
  return chavesDoGoogle
}

/**
 * Confere o token de identidade do Google: assinatura, emissor, destinatário,
 * validade, nonce e e-mail verificado. Lança em qualquer recusa.
 */
export async function conferirTokenGoogle(
  token: string,
  opcoes: { clientId: string; nonce: string; chaves: JWTVerifyGetKey }
): Promise<Lider> {
  const { payload } = await jwtVerify(token, opcoes.chaves, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: opcoes.clientId,
    algorithms: ["RS256"],
    requiredClaims: ["sub", "exp", "iat", "nonce"],
  })
  if (payload.aud !== opcoes.clientId) throw new Error("destinatário")
  if (!opcoes.nonce || payload.nonce !== opcoes.nonce) throw new Error("nonce")
  if (payload.email_verified !== true) throw new Error("e-mail não verificado")

  const { sub, email, name } = payload
  const nome = typeof name === "string" ? umaLinha(name).slice(0, 200) : ""
  return liderSchema.parse({ sub, email, nome: nome || email })
}

/** Derivada do AUTH_SECRET com rótulo próprio: não abre nada do Auth.js. */
function chaveDoCookie(): Uint8Array {
  const segredo = process.env.AUTH_SECRET
  if (!segredo) throw new Error("AUTH_SECRET não configurado.")
  return new Uint8Array(
    hkdfSync("sha256", segredo, "", "unistore:identidade-do-lider:v1", 32)
  )
}

const opcoesDoCookie = (validade: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: CAMINHO,
  maxAge: validade,
})

export async function gravarNonce(): Promise<string> {
  const nonce = randomBytes(32).toString("base64url")
  const jarra = await cookies()
  jarra.set(COOKIE_NONCE, nonce, opcoesDoCookie(DEZ_MINUTOS))
  return nonce
}

/** Uso único: quem lê também apaga. */
export async function consumirNonce(): Promise<string | null> {
  const jarra = await cookies()
  const nonce = jarra.get(COOKIE_NONCE)?.value
  jarra.delete({ name: COOKIE_NONCE, path: CAMINHO })
  return nonce || null
}

export async function gravarLider(lider: Lider): Promise<void> {
  const token = await new SignJWT({ nome: lider.nome, email: lider.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(lider.sub)
    .setIssuer(EMISSOR)
    .setAudience(PUBLICO)
    .setIssuedAt()
    .setExpirationTime(`${DUAS_HORAS}s`)
    .sign(chaveDoCookie())
  const jarra = await cookies()
  jarra.set(COOKIE_LIDER, token, opcoesDoCookie(DUAS_HORAS))
}

export function liderDeTeste(numero: 1 | 2): Lider {
  return {
    sub: `${PREFIXO_SIMULADO}${numero}`,
    nome: `TESTE Líder ${numero}`,
    email: `teste-lider-${numero}@exemplo.test`,
  }
}

/** Quem está identificado neste navegador, ou null. */
export async function lerLider(): Promise<Lider | null> {
  if (!identificacaoDisponivel()) return null
  const token = (await cookies()).get(COOKIE_LIDER)?.value
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, chaveDoCookie(), {
      issuer: EMISSOR,
      audience: PUBLICO,
      algorithms: ["HS256"],
      requiredClaims: ["sub", "exp"],
    })
    const { sub, nome, email } = payload
    const lider = liderSchema.parse({ sub, nome, email })
    if (lider.sub.startsWith(PREFIXO_SIMULADO) && !loginSimuladoAtivo()) {
      return null
    }
    return lider
  } catch {
    return null
  }
}

export async function esquecerLider(): Promise<void> {
  const jarra = await cookies()
  jarra.delete({ name: COOKIE_LIDER, path: CAMINHO })
}
