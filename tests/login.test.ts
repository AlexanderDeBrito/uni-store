import { beforeEach, describe, expect, it } from "vitest"
import { login } from "@/app/login/actions"
import { exigir, obterUsuarioAtual } from "@/lib/auth"
import { db } from "@/lib/db"
import {
  chaveLimite,
  consumirTentativa,
  obterIp,
} from "@/lib/limite-tentativas"
import { criarUsuario } from "./helpers/fabricas"
import { comoUsuario, fazerLogin } from "./helpers/sessao"

const SENHA = "TESTE-senha-certa"
const PARA_LOGIN = { name: "RedirectDeTeste", url: "/login" }
let usuario: Awaited<ReturnType<typeof criarUsuario>>

beforeEach(async () => {
  usuario = await criarUsuario({ senha: SENHA })
})

const errar = async (vezes: number, email = usuario.email, ip?: string) => {
  for (let i = 0; i < vezes; i++) {
    expect(await fazerLogin(email, `TESTE-errada-${i}`, ip)).toBe(false)
  }
}

describe("login", () => {
  it("abre sessão, sem diferenciar maiúsculas, e grava o último acesso", async () => {
    expect(await fazerLogin(` ${usuario.email.toUpperCase()} `, SENHA)).toBe(true)
    expect(await obterUsuarioAtual()).toMatchObject({
      id: usuario.id,
      papel: "OPERADOR",
    })
    const { ultimoAcesso } = await db.usuario.findUniqueOrThrow({
      where: { id: usuario.id },
    })
    expect(ultimoAcesso).toBeInstanceOf(Date)
  })

  it("curinga de SQL no login não casa com ninguém", async () => {
    expect(await fazerLogin("%", SENHA)).toBe(false)
    expect(await fazerLogin(usuario.email.replace("teste", "test_"), SENHA)).toBe(
      false
    )
  })

  it("a recusa tem mensagem única", async () => {
    const dados = new FormData()
    dados.set("email", usuario.email)
    dados.set("senha", "TESTE-errada")
    expect(await login({ ok: false }, dados)).toEqual({
      ok: false,
      message: "Usuário ou senha inválidos.",
    })
  })
})

describe("revogação", () => {
  it("usuário inativo não entra", async () => {
    await db.usuario.update({ where: { id: usuario.id }, data: { ativo: false } })
    expect(await fazerLogin(usuario.email, SENHA)).toBe(false)
  })

  it("desativar derruba a sessão já aberta", async () => {
    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
    await db.usuario.update({ where: { id: usuario.id }, data: { ativo: false } })

    expect(await obterUsuarioAtual()).toBeNull()
    await expect(exigir("dashboard.ver")).rejects.toMatchObject(PARA_LOGIN)
  })

  it("nova versão de sessão derruba o token antigo, e o próximo login vale", async () => {
    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
    await db.usuario.update({
      where: { id: usuario.id },
      data: { versaoSessao: { increment: 1 } },
    })
    expect(await obterUsuarioAtual()).toBeNull()

    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
    expect(await obterUsuarioAtual()).toMatchObject({ versaoSessao: 1 })
  })

  it("mudança de papel vale na sessão aberta", async () => {
    comoUsuario(usuario)
    await expect(exigir("producao.ver")).rejects.toMatchObject({
      url: "/dashboard",
    })
    await db.usuario.update({
      where: { id: usuario.id },
      data: { papel: "ADMIN" },
    })
    expect(await exigir("producao.ver")).toMatchObject({ papel: "ADMIN" })
  })
})

describe("limite de tentativas", () => {
  /** Faz o relógio andar: empurra os contadores para o passado. */
  const passar = (minutos: number) => db.$executeRaw`
    UPDATE "LimiteTentativa" SET
      "janelaInicio" = "janelaInicio" - ${minutos}::int * interval '1 minute',
      "bloqueadoAte" = "bloqueadoAte" - ${minutos}::int * interval '1 minute'
  `

  it("5 senhas erradas bloqueiam a certa por 15 minutos", async () => {
    await errar(5)
    expect(await fazerLogin(usuario.email, SENHA)).toBe(false)
    await passar(14)
    expect(await fazerLogin(usuario.email, SENHA)).toBe(false)
    await passar(2)
    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
  })

  it("o bloqueio vale de qualquer IP e não atinge outro login", async () => {
    const outro = await criarUsuario({ senha: SENHA })
    await errar(5)
    expect(await fazerLogin(usuario.email, SENHA, "198.51.100.7")).toBe(false)
    expect(await fazerLogin(outro.email, SENHA)).toBe(true)
  })

  it("acertar zera a contagem", async () => {
    await errar(4)
    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
    await errar(4)
    expect(await fazerLogin(usuario.email, SENHA)).toBe(true)
  })

  it("login inexistente também consome tentativa", async () => {
    const fantasma = "teste-nao-existe@example.test"
    await errar(3, fantasma)
    expect(
      await db.limiteTentativa.findUniqueOrThrow({
        where: { chave: chaveLimite("login", fantasma) },
      })
    ).toMatchObject({ contagem: 3 })
  })

  it("20 falhas do mesmo IP bloqueiam o IP; acertos não contam", async () => {
    const ip = "198.51.100.9"
    for (let i = 0; i < 25; i++) {
      expect(await fazerLogin(usuario.email, SENHA, ip)).toBe(true)
    }
    for (let i = 0; i < 20; i++) await errar(1, `teste-fantasma-${i}`, ip)
    expect(await fazerLogin(usuario.email, SENHA, ip)).toBe(false)
    expect(await fazerLogin(usuario.email, SENHA, "198.51.100.10")).toBe(true)
  })

  it("rajada simultânea não passa do limite", async () => {
    const regra = { limite: 5, janelaSeg: 60, bloqueioSeg: 60 }
    const res = await Promise.all(
      Array.from({ length: 30 }, () => consumirTentativa("login:TESTE", regra))
    )
    expect(res.filter(Boolean)).toHaveLength(5)
  })

  it.each([
    ["pela Cloudflare vale o visitante", "172.67.215.112", "203.0.113.9", "203.0.113.9"],
    ["pela Cloudflare em IPv6 também", "2606:4700::1", "2001:db8::9", "2001:db8::9"],
    ["direto no servidor o CF-Connecting-IP é ignorado", "198.51.100.1", "203.0.113.9", "198.51.100.1"],
    ["vizinho da faixa da Cloudflare não é a Cloudflare", "172.80.0.1", "203.0.113.9", "172.80.0.1"],
    ["o que vem antes na lista é invenção de quem chamou", "192.0.2.1, 198.51.100.1", null, "198.51.100.1"],
    ["IP da Cloudflare inventado no começo não abre a porta", "172.67.215.112, 198.51.100.1", "203.0.113.9", "198.51.100.1"],
    ["sem proxy na frente não há IP confiável", null, "203.0.113.9", "desconhecido"],
  ])("IP: %s", (_caso, encaminhado, cloudflare, esperado) => {
    const cabecalhos = new Headers()
    if (encaminhado) cabecalhos.set("x-forwarded-for", encaminhado)
    if (cloudflare) cabecalhos.set("cf-connecting-ip", cloudflare)
    expect(obterIp(cabecalhos)).toBe(esperado)
  })
})
