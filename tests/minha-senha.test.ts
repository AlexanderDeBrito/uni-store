import { compare } from "bcryptjs"
import { beforeEach, describe, expect, it } from "vitest"
import {
  TROCA_PENDENTE,
  exigir,
  exigirTrocaPendente,
  obterUsuarioAtual,
} from "@/lib/auth"
import { db } from "@/lib/db"
import { alterarMinhaSenha, trocarSenhaProvisoria } from "@/server/minha-senha"
import { redefinirSenha } from "@/server/usuarios"
import { criarUsuario } from "./helpers/fabricas"
import { comoUsuario, fazerLogin, semSessao } from "./helpers/sessao"

type Usuario = Awaited<ReturnType<typeof criarUsuario>>

const ATUAL = "TESTE-senha-atual"
const NOVA = "TESTE-senha-nova"
const INICIAL = { ok: false }
const PARA_LOGIN = { url: "/login" }
const TROCOU = { url: "/login?aviso=senha-alterada" }

const formulario = (campos: Record<string, string>) => {
  const dados = new FormData()
  for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
  return dados
}
const ler = (id: string) => db.usuario.findUniqueOrThrow({ where: { id } })

async function esperarTrocada(usuario: Usuario) {
  const depois = await ler(usuario.id)
  expect(depois).toMatchObject({
    deveTrocarSenha: false,
    versaoSessao: usuario.versaoSessao + 1,
  })
  expect(await compare(NOVA, depois.senhaHash)).toBe(true)
  expect(await db.auditoriaAcesso.findMany()).toMatchObject([
    { acao: "SENHA_ALTERADA", autorId: usuario.id, alvoId: usuario.id, detalhe: null },
  ])

  expect(await obterUsuarioAtual()).toBeNull() // saiu
  comoUsuario(usuario) // outra sessão, aberta antes da troca
  expect(await obterUsuarioAtual()).toBeNull()
  expect(await fazerLogin(usuario.email, ATUAL)).toBe(false)
  expect(await fazerLogin(usuario.email, NOVA)).toBe(true)
  expect(await exigir("dashboard.ver")).toMatchObject({ id: usuario.id })
}

describe("troca obrigatória", () => {
  let usuario: Usuario
  const trocar = (nova: string, confirmacao = nova) =>
    trocarSenhaProvisoria(INICIAL, formulario({ nova, confirmacao }))

  beforeEach(async () => {
    usuario = await criarUsuario({ senha: ATUAL, deveTrocarSenha: true })
    comoUsuario(usuario)
  })

  it("prende em /trocar-senha até trocar; depois volta ao normal", async () => {
    await expect(exigir("dashboard.ver")).rejects.toMatchObject({
      url: "/trocar-senha",
    })
    expect(await exigirTrocaPendente()).toMatchObject({ id: usuario.id })

    await expect(trocar(NOVA)).rejects.toMatchObject(TROCOU)
    await esperarTrocada(usuario)
  })

  it("recusa senha curta, sem confirmar ou igual à provisória", async () => {
    for (const [nova, confirmacao, mensagem] of [
      ["123456789", "123456789", "pelo menos 10"],
      [NOVA, `${NOVA}x`, "não conferem"],
      [ATUAL, ATUAL, "diferente da atual"],
      ["x".repeat(73), "x".repeat(73), "longa demais"],
    ]) {
      const res = await trocar(nova, confirmacao)
      expect(res.ok).toBe(false)
      expect(res.message).toContain(mensagem)
    }
    expect(await ler(usuario.id)).toEqual(usuario)
  })

  it("não serve de atalho sem a senha atual, nem sem sessão", async () => {
    const normal = await criarUsuario({ senha: ATUAL })
    comoUsuario(normal)
    await expect(trocar(NOVA)).rejects.toMatchObject({ url: "/dashboard" })
    await expect(exigirTrocaPendente()).rejects.toMatchObject({
      url: "/dashboard",
    })
    expect(await ler(normal.id)).toEqual(normal)

    semSessao()
    await expect(trocar(NOVA)).rejects.toMatchObject(PARA_LOGIN)
  })

  it('"Minha senha" também espera a troca obrigatória', async () => {
    const dados = formulario({ atual: ATUAL, nova: NOVA, confirmacao: NOVA })
    expect(await alterarMinhaSenha(INICIAL, dados)).toEqual({
      ok: false,
      message: TROCA_PENDENTE,
    })
  })
})

describe("minha senha", () => {
  let usuario: Usuario
  const alterar = (atual: string, nova = NOVA, confirmacao = nova) =>
    alterarMinhaSenha(INICIAL, formulario({ atual, nova, confirmacao }))

  beforeEach(async () => {
    usuario = await criarUsuario({ senha: ATUAL })
    comoUsuario(usuario)
  })

  it("troca, sai e entra com a nova", async () => {
    await expect(alterar(ATUAL)).rejects.toMatchObject(TROCOU)
    await esperarTrocada(usuario)
  })

  it("senha atual errada consome tentativa; a 5ª bloqueia até a certa", async () => {
    for (let i = 1; i <= 5; i++) {
      expect(await alterar("TESTE-errada")).toEqual({
        ok: false,
        message: "A senha atual não confere.",
      })
      expect(await db.limiteTentativa.findMany()).toMatchObject([{ contagem: i }])
    }
    expect((await alterar(ATUAL)).message).toContain("Muitas tentativas")
    expect(await ler(usuario.id)).toEqual(usuario)
  })

  it("recusa nova curta, igual ou sem confirmar, sem gastar tentativa", async () => {
    for (const [nova, confirmacao, mensagem] of [
      ["123456789", "123456789", "pelo menos 10"],
      [ATUAL, ATUAL, "diferente da atual"],
      [NOVA, "TESTE-outra-coisa", "não conferem"],
    ]) {
      const res = await alterar(ATUAL, nova, confirmacao)
      expect(res.ok).toBe(false)
      expect(res.message).toContain(mensagem)
    }
    expect(await ler(usuario.id)).toEqual(usuario)
    expect(await db.limiteTentativa.count()).toBe(0)
  })

  it("campos extras no formulário não têm efeito", async () => {
    const outro = await criarUsuario({ senha: ATUAL })
    const dados = formulario({
      atual: ATUAL,
      nova: NOVA,
      confirmacao: NOVA,
      id: outro.id,
      papel: "ADMIN",
      versaoSessao: "0",
    })
    await expect(alterarMinhaSenha(INICIAL, dados)).rejects.toMatchObject(TROCOU)
    expect(await ler(outro.id)).toEqual(outro)
    expect(await ler(usuario.id)).toMatchObject({
      papel: "OPERADOR",
      versaoSessao: 1,
    })
  })

  it("junto com a redefinição de um administrador, vale a do administrador", async () => {
    const admin = await criarUsuario({ papel: "ADMIN" })
    const minha = alterar(ATUAL).catch((e: unknown) => e)
    comoUsuario(admin)
    const { senhaProvisoria } = await redefinirSenha(usuario.id)
    await minha

    const { senhaHash, deveTrocarSenha } = await ler(usuario.id)
    expect(await compare(senhaProvisoria ?? "", senhaHash)).toBe(true)
    expect(deveTrocarSenha).toBe(true)
  })
})
