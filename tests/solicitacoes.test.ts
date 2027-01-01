import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import type { StatusSolicitacao } from "@prisma/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SEM_PERMISSAO } from "@/lib/auth"
import { db } from "@/lib/db"
import { ORDEM_DOS_STATUS, podeMudarStatus } from "@/lib/solicitacao-status"
import { enviarPedido } from "@/server/pedido-lider"
import {
  aprovarSolicitacao,
  atenderSolicitacaoComVenda,
  cancelarSolicitacao,
  encerrarSemVenda,
  gerarPedidoDeSolicitacoes,
  marcarPronta,
  reenviarEmail,
} from "@/server/solicitacoes"
import { rodarTarefas } from "./helpers/depois"
import {
  criarCongregacao,
  criarEvento,
  criarModelo,
  criarProduto,
  criarUsuario,
} from "./helpers/fabricas"
import { comoLider, configurarAreaPublica, lider, pedido } from "./helpers/lider"
import { comoUsuario } from "./helpers/sessao"

const smtp = vi.hoisted(() => ({ sendMail: vi.fn(), createTransport: vi.fn() }))
vi.mock("nodemailer", () => ({ createTransport: smtp.createTransport }))

let admin: Awaited<ReturnType<typeof criarUsuario>>
let operador: Awaited<ReturnType<typeof criarUsuario>>
let evento: Awaited<ReturnType<typeof criarEvento>>
let variacaoId: string
let id: string

beforeEach(async () => {
  configurarAreaPublica()
  for (const nome of ["HOST", "USER", "PASS", "FROM"]) {
    vi.stubEnv(`SMTP_${nome}`, `teste-${nome.toLowerCase()}`)
  }
  vi.spyOn(console, "error").mockImplementation(() => {})
  smtp.sendMail.mockReset().mockResolvedValue({})
  smtp.createTransport
    .mockReset()
    .mockReturnValue({ sendMail: smtp.sendMail, close: () => {} })

  admin = await criarUsuario({ papel: "ADMIN" })
  operador = await criarUsuario({ papel: "OPERADOR" })
  const { variacoes } = await criarProduto({
    usuarioId: admin.id,
    precoVenda: 4500,
    variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 10 }],
  })
  variacaoId = variacoes[0].id
  evento = await criarEvento([variacaoId], { pedidoPublicado: true })
  await comoLider(lider(1))
  await enviarPedido(
    pedido({
      slug: evento.slug,
      congregacaoId: (await criarCongregacao()).id,
      liderNome: "TESTE <b>Líder</b>",
      itens: [
        { pessoaNome: "TESTE Ana", variacaoId, quantidade: 2 },
        { pessoaNome: "TESTE Bia", variacaoId, quantidade: 1 },
      ],
    })
  )
  id = (await db.solicitacao.findFirstOrThrow()).id
  comoUsuario(admin)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const ler = () =>
  db.solicitacao.findUniqueOrThrow({
    where: { id },
    include: {
      itens: { orderBy: { pessoaNome: "asc" } },
      historico: { orderBy: { criadoEm: "asc" } },
      emails: { orderBy: { criadoEm: "asc" } },
    },
  })
const por = (status: StatusSolicitacao) =>
  db.solicitacao.update({ where: { id }, data: { status } })
const entregar = async (quantidades = [2, 1], valor = 13500) => {
  const { itens } = await ler()
  return atenderSolicitacaoComVenda(
    id,
    itens.map((i, n) => ({ itemId: i.id, quantidade: quantidades[n] })),
    [{ forma: "PIX", valor }]
  )
}

describe("andamento do pedido", () => {
  it("entrega paga toda em dinheiro usa o preço de dinheiro", async () => {
    await db.produto.updateMany({ data: { precoDinheiro: 4000 } })
    await por("PRONTA")
    const { itens } = await ler()
    const pagar = (...pagamentos: Parameters<typeof atenderSolicitacaoComVenda>[2]) =>
      atenderSolicitacaoComVenda(
        id,
        itens.map((i) => ({ itemId: i.id, quantidade: i.quantidade })),
        pagamentos
      )
    expect(await pagar({ forma: "DINHEIRO", valor: 13500 })).toMatchObject({ ok: false })
    expect(await pagar({ forma: "DINHEIRO", valor: 12000 })).toMatchObject({ ok: true })
    expect(await db.venda.findFirstOrThrow({ include: { itens: true } })).toMatchObject({
      total: 12000,
      itens: [{ quantidade: 3, precoUnitario: 4000 }],
    })
  })

  it("cada estado só aceita as passagens previstas", async () => {
    const acoes: [StatusSolicitacao, () => Promise<{ ok: boolean }>][] = [
      ["APROVADA", () => aprovarSolicitacao(id, 0)],
      ["PRONTA", () => marcarPronta(id)],
      ["CANCELADA", () => cancelarSolicitacao(id, "TESTE motivo")],
      ["ATENDIDA", () => encerrarSemVenda(id)],
    ]
    for (const de of ORDEM_DOS_STATUS) {
      for (const [para, agir] of acoes) {
        await por(de)
        const caso = `${de} → ${para}`
        const valida = podeMudarStatus(de, para)
        expect((await agir()).ok, caso).toBe(valida)
        expect((await ler()).status, caso).toBe(valida ? para : de)
      }
    }
    expect(podeMudarStatus("ABERTA", "PRONTA")).toBe(false)
    expect(podeMudarStatus("ABERTA", "ATENDIDA")).toBe(false)
    expect(podeMudarStatus("ATENDIDA", "CANCELADA")).toBe(false)
    expect(podeMudarStatus("CANCELADA", "ABERTA")).toBe(false)
  })

  it("aprovar grava marco, autor, histórico e e-mail; clique duplo vale um", async () => {
    const respostas = await Promise.all([
      aprovarSolicitacao(id, 0),
      aprovarSolicitacao(id, 0),
    ])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    const s = await ler()
    expect(s).toMatchObject({ status: "APROVADA", aprovadoPorId: admin.id })
    expect(s.aprovadoEm).toBeInstanceOf(Date)
    expect(s.historico).toHaveLength(2)
    expect(s.historico[1]).toMatchObject({
      autor: "EQUIPE",
      usuarioId: admin.id,
      statusDe: "ABERTA",
      statusPara: "APROVADA",
    })
    expect(s.emails.map((e) => e.tipo)).toEqual(["RECEBIDO", "APROVADO"])
  })

  it("não aprova o que o líder mudou depois de aberta a tela", async () => {
    await db.solicitacao.update({ where: { id }, data: { alteracoesLider: 1 } })
    expect((await aprovarSolicitacao(id, 0)).message).toContain("alterou")
    expect((await ler()).status).toBe("ABERTA")
  })

  it("cancelar exige motivo, que fica gravado", async () => {
    expect((await cancelarSolicitacao(id, "  ")).ok).toBe(false)
    expect((await cancelarSolicitacao(id, "TESTE sem peça")).ok).toBe(true)
    expect(await ler()).toMatchObject({
      status: "CANCELADA",
      motivoCancelamento: "TESTE sem peça",
      emails: [{}, { tipo: "CANCELADO" }],
    })
  })

  it("operador entrega, mas não aprova, apronta, cancela nem reenvia", async () => {
    comoUsuario(operador)
    const { emails } = await ler()
    for (const resposta of [
      await aprovarSolicitacao(id, 0),
      await marcarPronta(id),
      await cancelarSolicitacao(id, "TESTE motivo"),
      await encerrarSemVenda(id),
      await reenviarEmail(emails[0].id),
    ]) {
      expect(resposta).toEqual({ ok: false, message: SEM_PERMISSAO })
    }
    await por("PRONTA")
    expect((await entregar()).ok).toBe(true)
  })

  it("o pedido de produção leva só as aprovadas", async () => {
    await db.produto.updateMany({ data: { modeloId: (await criarModelo()).id } })
    const gerar = () => {
      const dados = new FormData()
      for (const [nome, valor] of Object.entries({
        eventoId: evento.id,
        identificacao: "TESTE Lote",
        dataPedido: "2030-01-01",
        dataPrevisaoEntrega: "2030-01-10",
        precoPorPeca: "20,00",
      })) {
        dados.set(nome, valor)
      }
      return gerarPedidoDeSolicitacoes({ ok: false }, dados)
    }
    expect((await gerar()).message).toContain("aprovadas")
    await aprovarSolicitacao(id, 0)
    expect((await gerar()).ok).toBe(true)
    const producao = await db.pedidoProducao.findFirstOrThrow({ include: { itens: true } })
    expect(producao.itens).toMatchObject([{ quantidadePedida: 3 }])
    expect(await ler()).toMatchObject({
      status: "EM_PRODUCAO",
      pedidoProducaoId: producao.id,
    })
    expect((await gerar()).ok).toBe(false)
  })
})

describe("entrega", () => {
  beforeEach(() => por("PRONTA"))

  it("grava marco, autor, venda, baixa e e-mail", async () => {
    comoUsuario(operador)
    expect((await entregar([2, 0], 9000)).ok).toBe(true)
    const s = await ler()
    expect(s).toMatchObject({
      status: "ATENDIDA",
      entreguePorId: operador.id,
      itens: [{ quantidadeEntregue: 2 }, { quantidadeEntregue: 0 }],
      emails: [{}, { tipo: "ENTREGUE", status: "PENDENTE" }],
    })
    expect(s.entregueEm).toBeInstanceOf(Date)
    expect(s.historico.at(-1)).toMatchObject({ usuarioId: operador.id, statusPara: "ATENDIDA" })
    expect(
      await db.venda.findUniqueOrThrow({
        where: { id: s.vendaId ?? "" },
        include: { itens: true },
      })
    ).toMatchObject({ total: 9000, itens: [{ quantidade: 2 }] })
    expect(
      await db.variacao.findUniqueOrThrow({ where: { id: variacaoId } })
    ).toMatchObject({ estoqueAtual: 8, estoqueReservado: 0 })
  })

  it("duas entregas ao mesmo tempo viram uma venda só", async () => {
    const respostas = await Promise.all([entregar(), entregar()])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(await db.venda.count()).toBe(1)
  })

  it("não leva a peça presa por reserva, e a recusa desfaz tudo", async () => {
    await db.variacao.update({
      where: { id: variacaoId },
      data: { estoqueReservado: 8 },
    })
    expect((await entregar()).ok).toBe(false)
    expect(await ler()).toMatchObject({ status: "PRONTA", vendaId: null, emails: [{}] })
    expect(await db.venda.count()).toBe(0)
  })
})

describe("e-mail", () => {
  it("sai depois de gravar, para o e-mail da conta, com HTML escapado e o link", async () => {
    expect(smtp.sendMail).not.toHaveBeenCalled()
    await rodarTarefas()
    expect(smtp.sendMail).toHaveBeenCalledOnce()
    const [mensagem] = smtp.sendMail.mock.calls[0]
    const s = await ler()
    expect(mensagem.to).toEqual({ name: "", address: lider(1).email })
    expect(mensagem.subject).toContain("S-0001")
    expect(mensagem.html).toContain("TESTE &lt;b&gt;Líder&lt;/b&gt;")
    expect(mensagem.html).not.toContain("<b>")
    expect(mensagem.text).toContain(
      `https://loja.exemplo.test/pedido/${s.tokenAcompanhamento}`
    )
    expect(s.emails).toMatchObject([{ status: "ENVIADO", tentativas: 1 }])
  })

  it("o assunto não carrega quebra de linha do nome da campanha", async () => {
    await db.evento.update({
      where: { id: evento.id },
      data: { nome: "TESTE\r\nBcc: x@exemplo.test" },
    })
    await aprovarSolicitacao(id, 0)
    await rodarTarefas()
    for (const [m] of smtp.sendMail.mock.calls) expect(m.subject).not.toMatch(/[\r\n]/)
  })

  it("falha deixa FALHOU sem perder o pedido nem expor o erro; reenviar resolve", async () => {
    smtp.sendMail.mockRejectedValue(
      Object.assign(new Error("teste-pass teste-user"), { code: "EAUTH", responseCode: 535 })
    )
    await rodarTarefas()
    const falhou = await ler()
    expect(falhou).toMatchObject({ status: "ABERTA", emails: [{ status: "FALHOU" }] })
    expect(falhou.emails[0].ultimoErro).toContain("535")
    expect(falhou.emails[0].ultimoErro).not.toContain("teste-pass")

    smtp.sendMail.mockReset().mockResolvedValue({})
    const emailId = falhou.emails[0].id
    // Clique duplo: um e-mail só.
    const respostas = await Promise.all([reenviarEmail(emailId), reenviarEmail(emailId)])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(smtp.sendMail).toHaveBeenCalledOnce()
    expect((await ler()).emails).toMatchObject([
      { status: "ENVIADO", tentativas: 2, ultimoErro: null },
    ])
    expect(await db.solicitacao.count()).toBe(1)
  })

  it("sem servidor configurado, falha sem tentar conectar", async () => {
    vi.stubEnv("SMTP_HOST", "")
    await rodarTarefas()
    expect(smtp.createTransport).not.toHaveBeenCalled()
    expect((await ler()).emails).toMatchObject([{ status: "FALHOU" }])
  })

  it("modo arquivo grava na pasta local e é recusado em produção", async () => {
    vi.stubEnv("EMAIL_MODO", "arquivo")
    const pasta = mkdtempSync(path.join(tmpdir(), "unistore-email-"))
    vi.spyOn(process, "cwd").mockReturnValue(pasta)
    const emails = path.join(pasta, ".dev-local", "emails")
    try {
      vi.stubEnv("NODE_ENV", "production")
      await rodarTarefas()
      expect((await ler()).emails).toMatchObject([{ status: "FALHOU" }])
      expect(existsSync(emails)).toBe(false)

      vi.stubEnv("NODE_ENV", "test")
      expect((await reenviarEmail((await ler()).emails[0].id)).ok).toBe(true)
      const texto = readdirSync(emails).find((a) => a.endsWith(".txt")) ?? ""
      expect(readFileSync(path.join(emails, texto), "utf8")).toContain("S-0001")
      expect(smtp.sendMail).not.toHaveBeenCalled()
    } finally {
      rmSync(pasta, { recursive: true, force: true })
    }
  })

  it("pedido antigo, sem conta Google, segue sem e-mail", async () => {
    await db.solicitacao.update({ where: { id }, data: { solicitanteEmail: null } })
    expect((await aprovarSolicitacao(id, 0)).ok).toBe(true)
    expect((await ler()).emails).toHaveLength(1)
  })
})
