import { beforeEach, describe, expect, it } from "vitest"
import { SEM_PERMISSAO, exigir, obterUsuarioAtual } from "@/lib/auth"
import { db } from "@/lib/db"
import {
  buscarHistorico,
  criarUsuario as criarPelaTela,
  editarUsuario,
  reativarAcesso,
  redefinirSenha,
  revogarAcesso,
  type DadosUsuario,
} from "@/server/usuarios"
import { criarVenda } from "@/server/vendas"
import { criarProduto, criarUsuario } from "./helpers/fabricas"
import { comoUsuario, fazerLogin, semSessao } from "./helpers/sessao"

type Usuario = Awaited<ReturnType<typeof criarUsuario>>

const SENHA = "TESTE-senha-certa"
const FORMATO_DA_SENHA = /^([a-zA-Z2-9]{4}-){3}[a-zA-Z2-9]{4}$/
let admin: Usuario

beforeEach(async () => {
  admin = await criarUsuario({ papel: "ADMIN" })
  comoUsuario(admin)
})

const ler = (id: string) => db.usuario.findUniqueOrThrow({ where: { id } })
const auditoria = (alvoId: string) =>
  db.auditoriaAcesso.findMany({ where: { alvoId }, orderBy: { criadoEm: "asc" } })
const adminsAtivos = () =>
  db.usuario.count({ where: { papel: "ADMIN", ativo: true } })

const novo = (mudancas: Partial<DadosUsuario> = {}): DadosUsuario => ({
  nome: "TESTE Pessoa",
  email: "teste-pessoa",
  papel: "OPERADOR",
  ativo: true,
  ...mudancas,
})

/** O que a tela de edição envia: todos os campos, com as mudanças. */
const edicao = (
  { id, nome, email, papel, ativo }: Usuario,
  mudancas: Partial<DadosUsuario> = {}
) => ({ id, nome, email, papel, ativo, ...mudancas })

async function criar(dados = novo()) {
  const { ok, senhaProvisoria } = await criarPelaTela(dados)
  if (!ok || !senhaProvisoria) throw new Error("a criação falhou")
  const usuario = await db.usuario.findUniqueOrThrow({
    where: { email: dados.email.toLowerCase() },
  })
  return { usuario, senhaProvisoria }
}

it("OPERADOR e anônimo não passam, mesmo com dados válidos", async () => {
  const operador = await criarUsuario()
  const alvo = await criarUsuario()
  const acoes = [
    () => criarPelaTela(novo()),
    () => editarUsuario(edicao(alvo, { papel: "ADMIN" })),
    () => editarUsuario(edicao(operador, { papel: "ADMIN" })),
    () => revogarAcesso(alvo.id),
    () => reativarAcesso(alvo.id),
    () => redefinirSenha(alvo.id),
    () => buscarHistorico(alvo.id),
  ]
  const antes = await db.usuario.findMany({ orderBy: { id: "asc" } })

  for (const executar of acoes) {
    comoUsuario(operador)
    expect(await executar()).toEqual({ ok: false, message: SEM_PERMISSAO })
    semSessao()
    await expect(executar()).rejects.toMatchObject({ url: "/login" })
  }
  expect(await db.usuario.findMany({ orderBy: { id: "asc" } })).toEqual(antes)
  expect(await db.auditoriaAcesso.count()).toBe(0)
})

describe("criar", () => {
  it("nasce com troca pendente, e a senha provisória entra", async () => {
    const { usuario, senhaProvisoria } = await criar()

    expect(senhaProvisoria).toMatch(FORMATO_DA_SENHA)
    expect(usuario).toMatchObject({
      nome: "TESTE Pessoa",
      papel: "OPERADOR",
      ativo: true,
      deveTrocarSenha: true,
    })
    expect(usuario.senhaHash).not.toContain(senhaProvisoria)
    expect(await auditoria(usuario.id)).toMatchObject([
      { acao: "USUARIO_CRIADO", autorId: admin.id },
    ])
    expect(await fazerLogin("TESTE-Pessoa", senhaProvisoria)).toBe(true)
  })

  it("recusa login que só muda nas maiúsculas, também de cadastro antigo", async () => {
    await criar()
    await db.usuario.create({
      data: { nome: "TESTE", email: "Teste-Antigo", senhaHash: "TESTE" },
    })
    for (const email of ["TESTE-pessoa", "teste-antigo"]) {
      const res = await criarPelaTela(novo({ email }))
      expect(res).toEqual({
        ok: false,
        message: "Já existe um usuário com esse e-mail ou usuário.",
      })
    }
    expect(await db.usuario.count()).toBe(3)
  })

  it("dois envios simultâneos do mesmo login criam um só", async () => {
    const res = await Promise.all([criarPelaTela(novo()), criarPelaTela(novo())])
    expect(res.filter((r) => r.ok)).toHaveLength(1)
    expect(await db.usuario.count({ where: { email: "teste-pessoa" } })).toBe(1)
  })

  it("nome com HTML é gravado e devolvido como texto puro", async () => {
    const nome = "<img src=x onerror=alert(1)>"
    const { usuario } = await criar(novo({ nome }))
    expect(usuario.nome).toBe(nome)

    const alvo = await criarUsuario()
    comoUsuario(usuario) // autor com esse nome aparece no histórico
    await db.usuario.update({
      where: { id: usuario.id },
      data: { papel: "ADMIN", deveTrocarSenha: false },
    })
    await revogarAcesso(alvo.id)
    expect(await buscarHistorico(alvo.id)).toMatchObject({
      registros: [{ oQue: "Acesso revogado", quem: nome }],
    })
  })

  it("recusa campo vazio, papel inventado e login com espaço", async () => {
    for (const [mudanca, mensagem] of [
      [{ nome: "  " }, "Informe o nome"],
      [{ email: "" }, "Informe o e-mail"],
      [{ email: "teste pessoa" }, "não pode ter espaços"],
      [{ papel: "DONO" }, "Escolha o papel"],
    ] as const) {
      const res = await criarPelaTela({ ...novo(), ...mudanca } as DadosUsuario)
      expect(res.message).toContain(mensagem)
    }
    expect(await db.usuario.count()).toBe(1)
  })
})

it("campo extra no envio é recusado e nada muda", async () => {
  const alvo = await criarUsuario({ versaoSessao: 4 })
  const outro = await criarUsuario()
  const antes = await db.usuario.findMany({ orderBy: { id: "asc" } })

  for (const extra of [
    { versaoSessao: 0 },
    { senhaHash: "TESTE" },
    { deveTrocarSenha: false },
  ]) {
    expect(await criarPelaTela({ ...novo(), ...extra })).toMatchObject({ ok: false })
    expect(
      await editarUsuario({ ...edicao(alvo, { nome: "TESTE Outro" }), ...extra })
    ).toMatchObject({ ok: false })
  }
  // Criar com o id de alguém não pode virar edição dessa pessoa.
  expect(await criarPelaTela({ ...novo(), ...{ id: outro.id } })).toMatchObject({
    ok: false,
  })
  expect(await db.usuario.findMany({ orderBy: { id: "asc" } })).toEqual(antes)
})

describe("editar", () => {
  it("trocar papel vale na hora e grava auditoria com autor", async () => {
    const alvo = await criarUsuario()
    expect(await editarUsuario(edicao(alvo, { papel: "ADMIN" }))).toMatchObject({
      ok: true,
    })
    expect(await auditoria(alvo.id)).toMatchObject([
      {
        acao: "PAPEL_ALTERADO",
        autorId: admin.id,
        detalhe: { de: "OPERADOR", para: "ADMIN" },
      },
    ])
    comoUsuario(alvo)
    expect(await exigir("usuarios.gerenciar")).toMatchObject({ id: alvo.id })
  })

  it("nome e login mudam sem derrubar a sessão; o valor não vai à auditoria", async () => {
    const alvo = await criarUsuario()
    await editarUsuario(edicao(alvo, { nome: "TESTE Novo", email: "Teste-Novo" }))

    expect(await ler(alvo.id)).toMatchObject({
      nome: "TESTE Novo",
      email: "teste-novo",
      versaoSessao: 0,
      senhaHash: alvo.senhaHash,
    })
    const registros = await auditoria(alvo.id)
    expect(registros).toMatchObject([
      { acao: "USUARIO_EDITADO", detalhe: { campos: ["nome", "login"] } },
    ])
    expect(JSON.stringify(registros)).not.toContain(alvo.email)
  })

  it("recusa login de outra pessoa; salvar sem mudar não gera auditoria", async () => {
    const alvo = await criarUsuario()
    expect(
      await editarUsuario(edicao(alvo, { email: admin.email.toUpperCase() }))
    ).toMatchObject({ ok: false, message: expect.stringContaining("Já existe") })
    expect(await editarUsuario(edicao(alvo))).toMatchObject({ ok: true })
    expect(await auditoria(alvo.id)).toEqual([])
  })

  it("desligar 'ativo' na edição derruba a sessão como revogar", async () => {
    const alvo = await criarUsuario()
    await editarUsuario(edicao(alvo, { ativo: false }))
    expect(await ler(alvo.id)).toMatchObject({ ativo: false, versaoSessao: 1 })
    expect(await auditoria(alvo.id)).toMatchObject([{ acao: "ACESSO_REVOGADO" }])
  })
})

describe("revogar e reativar", () => {
  it("bloqueia na hora, mantém o histórico e volta ao reativar", async () => {
    const alvo = await criarUsuario({ senha: SENHA })
    const produto = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    expect(await fazerLogin(alvo.email, SENHA)).toBe(true)
    const { vendaId } = await criarVenda({
      nome: "TESTE Cliente",
      formaPagamento: "PIX",
      itens: [{ variacaoId: produto.variacoes[0].id, quantidade: 1 }],
    })

    comoUsuario(admin)
    expect(await revogarAcesso(alvo.id)).toMatchObject({ ok: true })

    expect(await fazerLogin(alvo.email, SENHA)).toBe(false)
    comoUsuario(alvo) // sessão aberta antes da revogação
    expect(await obterUsuarioAtual()).toBeNull()
    const doAlvo = { where: { usuarioId: alvo.id } }
    expect(await db.venda.findMany(doAlvo)).toMatchObject([{ id: vendaId }])
    expect(await db.movimentacaoEstoque.count(doAlvo)).toBe(1)

    comoUsuario(admin)
    expect(await revogarAcesso(alvo.id)).toMatchObject({ ok: false })
    expect(await reativarAcesso(alvo.id)).toMatchObject({ ok: true })
    comoUsuario(alvo) // a sessão antiga não ressuscita
    expect(await obterUsuarioAtual()).toBeNull()
    expect(await fazerLogin(alvo.email, SENHA)).toBe(true)
    expect(await obterUsuarioAtual()).toMatchObject({ id: alvo.id })

    expect(await auditoria(alvo.id)).toMatchObject([
      { acao: "ACESSO_REVOGADO", autorId: admin.id },
      { acao: "ACESSO_REATIVADO", autorId: admin.id },
    ])
  })

  it("usuário inexistente é recusado", async () => {
    for (const acao of [revogarAcesso, reativarAcesso, redefinirSenha]) {
      expect(await acao("TESTE-nao-existe")).toEqual({
        ok: false,
        message: "Usuário não encontrado.",
      })
    }
  })
})

describe("redefinir senha", () => {
  it("troca a senha, derruba a sessão, exige nova e libera login bloqueado", async () => {
    const alvo = await criarUsuario({ senha: SENHA })
    for (let i = 0; i < 5; i++) await fazerLogin(alvo.email, "TESTE-errada")
    comoUsuario(admin)

    const { senhaProvisoria } = await redefinirSenha(alvo.id)
    if (!senhaProvisoria) throw new Error("não veio senha provisória")

    comoUsuario(alvo)
    expect(await obterUsuarioAtual()).toBeNull()
    expect(await fazerLogin(alvo.email, SENHA)).toBe(false)
    expect(await fazerLogin(alvo.email, senhaProvisoria)).toBe(true)
    expect(await obterUsuarioAtual()).toMatchObject({ deveTrocarSenha: true })
    expect(await auditoria(alvo.id)).toMatchObject([
      { acao: "SENHA_REDEFINIDA", autorId: admin.id },
    ])
  })

  it("a própria senha não se redefine por aqui", async () => {
    expect(await redefinirSenha(admin.id)).toMatchObject({ ok: false })
    expect(await ler(admin.id)).toEqual(admin)
  })
})

it("senha provisória não aparece na auditoria nem no histórico", async () => {
  const { usuario, senhaProvisoria } = await criar()
  const outra = (await redefinirSenha(usuario.id)).senhaProvisoria ?? ""
  expect(outra).toMatch(FORMATO_DA_SENHA)
  expect(outra).not.toBe(senhaProvisoria)

  const gravado = JSON.stringify([
    await db.auditoriaAcesso.findMany(),
    await db.usuario.findMany(),
    await buscarHistorico(usuario.id),
  ])
  expect(gravado).toContain("SENHA_REDEFINIDA")
  expect(gravado).not.toContain(senhaProvisoria)
  expect(gravado).not.toContain(outra)
})

it("histórico: o que, quem e quando, do mais novo ao mais antigo", async () => {
  const { usuario } = await criar()
  await editarUsuario(edicao(usuario, { papel: "ADMIN" }))
  await db.auditoriaAcesso.create({
    data: {
      acao: "SENHA_REDEFINIDA",
      alvoId: usuario.id,
      criadoEm: new Date("2020-01-15T02:30:00Z"),
    },
  })
  expect(await buscarHistorico(usuario.id)).toMatchObject({
    ok: true,
    registros: [
      { oQue: "Papel alterado: de Operador para Administrador", quem: admin.nome },
      { oQue: "Usuário criado como Operador", quem: admin.nome },
      {
        oQue: "Senha redefinida",
        quem: "Script no servidor",
        quando: "14/01/2020, 23:30", // horário de Brasília
      },
    ],
  })
})

describe("travas de administrador", () => {
  const tirar = {
    revogar: (u: Usuario) => revogarAcesso(u.id),
    rebaixar: (u: Usuario) => editarUsuario(edicao(u, { papel: "OPERADOR" })),
    desativar: (u: Usuario) => editarUsuario(edicao(u, { ativo: false })),
  }

  it.each(Object.entries(tirar))("%s a si mesmo é recusado", async (_, acao) => {
    await criarUsuario({ papel: "ADMIN" })
    expect(await acao(admin)).toEqual({
      ok: false,
      message: "Você não pode revogar nem rebaixar o seu próprio acesso.",
    })
    expect(await ler(admin.id)).toEqual(admin)
  })

  it.each(Object.entries(tirar))(
    "%s o último administrador ativo é recusado",
    async (_, acao) => {
      await criarUsuario({ papel: "ADMIN", ativo: false }) // revogado não conta
      const res = await acao(admin)
      expect(res.ok).toBe(false)
      expect(res.message).toContain("último administrador ativo")
      expect(await ler(admin.id)).toEqual(admin)
      expect(await db.auditoriaAcesso.count()).toBe(0)
    }
  )

  it("havendo outro, um administrador pode ser rebaixado", async () => {
    const outro = await criarUsuario({ papel: "ADMIN" })
    expect(await tirar.rebaixar(outro)).toMatchObject({ ok: true })
    expect(await adminsAtivos()).toBe(1)
  })

  it.each(Object.entries(tirar))(
    "dois administradores tentando %s um ao outro ao mesmo tempo: sobra um",
    async (_, acao) => {
      for (let rodada = 0; rodada < 5; rodada++) {
        await db.usuario.updateMany({ data: { ativo: false } })
        const a = await criarUsuario({ papel: "ADMIN" })
        const b = await criarUsuario({ papel: "ADMIN" })

        // A sessão é lida logo no início da action, antes do primeiro await
        // terminar: cada chamada fica com o seu autor.
        comoUsuario(a)
        const deA = acao(b)
        comoUsuario(b)
        const deB = acao(a)
        const res = await Promise.all([deA, deB])

        expect(res.filter((r) => r.ok)).toHaveLength(1)
        expect(await adminsAtivos()).toBe(1)
      }
    }
  )
})
