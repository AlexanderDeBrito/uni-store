import { decode, encode } from "next-auth/jwt"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { exigir, exigirNaAction } from "@/lib/auth"
import { db } from "@/lib/db"
import {
  conferirTokenGoogle,
  gravarLider,
  lerLider,
  liderDeTeste,
} from "@/lib/lider-identidade"
import { PERMISSOES } from "@/lib/permissoes"
import { proxy } from "@/proxy"
import {
  entrarComGoogle,
  entrarComoLiderDeTeste,
  prepararLogin,
  sairDoPedido,
} from "@/server/pedido-lider"
import { cookies } from "./helpers/cabecalhos"
import { criarUsuario } from "./helpers/fabricas"
import {
  CLIENTE,
  comoLider,
  configurarAreaPublica,
  criarEmissor,
  lider,
} from "./helpers/lider"
import { comoUsuario } from "./helpers/sessao"

const google = await criarEmissor()

// Só a origem das chaves é trocada: a conferência é a de verdade, sem rede.
vi.mock("@/lib/lider-identidade", async (original) => ({
  ...(await original<typeof import("@/lib/lider-identidade")>()),
  chavesPublicasDoGoogle: () => google.chaves,
}))

const COOKIE = "unistore-lider"
const NONCE = "unistore-lider-nonce"

beforeEach(configurarAreaPublica)
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("token do Google", () => {
  const conferir = (token: string, nonce = "nonce-certo", chaves = google.chaves) =>
    conferirTokenGoogle(token, { clientId: CLIENTE, nonce, chaves })

  it("aceita o válido e devolve só identificador, nome e e-mail", async () => {
    expect(await conferir(await google.assinar())).toEqual(lider(1))
  })

  it("nome com quebra de linha vira uma linha; sem nome, vale o e-mail", async () => {
    expect(
      (await conferir(await google.assinar({ name: "TESTE\r\nBcc: x" }))).nome
    ).toBe("TESTE Bcc: x")
    expect((await conferir(await google.assinar({ name: undefined }))).nome).toBe(
      lider(1).email
    )
  })

  const vencido = Math.floor(Date.now() / 1000) - 10
  it.each([
    ["destinatário de outro sistema", { aud: "outro.exemplo.test" }],
    ["mais de um destinatário", { aud: [CLIENTE, "outro.exemplo.test"] }],
    ["emissor errado", { iss: "https://emissor.exemplo.test" }],
    ["vencido", { exp: vencido }],
    ["sem validade", { exp: undefined }],
    ["e-mail não verificado", { email_verified: false }],
    ["e-mail verificado em texto", { email_verified: "true" }],
    ["sem e-mail", { email: undefined }],
    ["nonce diferente", { nonce: "outro" }],
    ["sem nonce", { nonce: undefined }],
  ])("recusa %s", async (_, conteudo) => {
    await expect(conferir(await google.assinar(conteudo))).rejects.toThrow()
  })

  it("recusa assinatura de outra chave e token sem assinatura", async () => {
    const falso = await criarEmissor()
    await expect(conferir(await falso.assinar())).rejects.toThrow()

    const [, corpo] = (await google.assinar()).split(".")
    const semAssinatura = Buffer.from('{"alg":"none"}').toString("base64url")
    await expect(conferir(`${semAssinatura}.${corpo}.`)).rejects.toThrow()
  })
})

describe("pré-login", () => {
  it("troca o token por um cookie só da área pública, sem criar usuário", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const { nonce } = await prepararLogin()
    expect((await cookies()).get(NONCE)).toMatchObject({
      value: nonce,
      httpOnly: true,
      path: "/solicitacao",
    })

    expect(await entrarComGoogle(await google.assinar({ nonce }))).toEqual({ ok: true })
    expect((await cookies()).get(COOKIE)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/solicitacao",
      maxAge: 7200,
    })
    expect(await lerLider()).toEqual(lider(1))
    expect(await db.usuario.count()).toBe(0)

    await sairDoPedido()
    expect(await lerLider()).toBeNull()
  })

  it("o nonce vale uma vez só", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const { nonce } = await prepararLogin()
    const token = await google.assinar({ nonce })
    expect((await entrarComGoogle(token)).ok).toBe(true)
    await sairDoPedido()
    expect((await entrarComGoogle(token)).ok).toBe(false)
    expect(await lerLider()).toBeNull()
  })

  it("token recusado não identifica ninguém, e tentar demais bloqueia", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    for (let i = 0; i < 40; i++) {
      await prepararLogin()
      expect((await entrarComGoogle("xpto")).ok).toBe(false)
    }
    const { nonce } = await prepararLogin()
    const bom = await google.assinar({ nonce })
    expect((await entrarComGoogle(bom)).message).toContain("Muitos envios")
    expect(await lerLider()).toBeNull()
    expect(JSON.stringify(log.mock.calls)).not.toContain("xpto")
  })

  it("sem GOOGLE_CLIENT_ID não prepara, não entra e não lê cookie antigo", async () => {
    await comoLider(lider(1))
    vi.stubEnv("GOOGLE_CLIENT_ID", "")
    expect(await prepararLogin()).toEqual({ nonce: null })
    expect((await entrarComGoogle(await google.assinar())).ok).toBe(false)
    expect(await lerLider()).toBeNull()
  })
})

describe("modo simulado", () => {
  it("entra só com a variável ligada", async () => {
    expect((await entrarComoLiderDeTeste(1)).ok).toBe(false)
    vi.stubEnv("PEDIDO_LOGIN_SIMULADO", "1")
    expect((await entrarComoLiderDeTeste(1)).ok).toBe(true)
    expect(await lerLider()).toEqual(liderDeTeste(1))
  })

  it("em produção recusa mesmo com a variável, e o cookie simulado não vale", async () => {
    await gravarLider(liderDeTeste(1))
    vi.stubEnv("PEDIDO_LOGIN_SIMULADO", "1")
    vi.stubEnv("NODE_ENV", "production")
    expect((await entrarComoLiderDeTeste(1)).ok).toBe(false)
    expect(await lerLider()).toBeNull()
  })
})

describe("área pública e painel não se misturam", () => {
  const PARA_LOGIN = { name: "RedirectDeTeste", url: "/login" }
  const salt = "authjs.session-token"
  const secret = "TESTE-segredo-que-so-existe-nos-testes"

  it("o cookie do líder não abre página nem action interna", async () => {
    await comoLider(lider(1))
    for (const permissao of PERMISSOES) {
      await expect(exigir(permissao), permissao).rejects.toMatchObject(PARA_LOGIN)
      await expect(exigirNaAction(permissao), permissao).rejects.toMatchObject(PARA_LOGIN)
    }
    const cookie = `${COOKIE}=${(await cookies()).get(COOKIE)?.value}`
    const res = proxy(
      new NextRequest("http://localhost/dashboard", { headers: { cookie } })
    )
    expect(res.status).toBe(303)
  })

  it("nem renomeado para o cookie do painel: o Auth.js não abre o conteúdo", async () => {
    await comoLider(lider(1))
    const token = (await cookies()).get(COOKIE)?.value
    await expect(decode({ token, secret, salt })).rejects.toThrow()
  })

  it("a sessão do painel não identifica líder", async () => {
    const usuario = await criarUsuario({ papel: "ADMIN" })
    comoUsuario(usuario)
    const jarra = await cookies()
    const sessao = await encode({
      token: { sub: usuario.id, nome: usuario.nome, email: usuario.email },
      secret,
      salt,
    })
    jarra.set(salt, sessao)
    expect(await lerLider()).toBeNull()
    jarra.set(COOKIE, sessao)
    expect(await lerLider()).toBeNull()
  })

  it("cookie adulterado, vencido ou de outro segredo não vale", async () => {
    await comoLider(lider(1))
    const jarra = await cookies()
    const bom = jarra.get(COOKIE)?.value ?? ""
    const [cabeca, , assinatura] = bom.split(".")
    const outro = Buffer.from(
      JSON.stringify({ sub: "x", nome: "x", email: "x@exemplo.test" })
    ).toString("base64url")
    jarra.set(COOKIE, `${cabeca}.${outro}.${assinatura}`)
    expect(await lerLider()).toBeNull()

    jarra.set(COOKIE, bom)
    vi.stubEnv("AUTH_SECRET", "TESTE-outro-segredo")
    expect(await lerLider()).toBeNull()
    vi.stubEnv("AUTH_SECRET", secret)
    expect(await lerLider()).toEqual(lider(1))

    vi.useFakeTimers({ now: Date.now() + 2 * 60 * 60 * 1000 + 1000, toFake: ["Date"] })
    try {
      expect(await lerLider()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
