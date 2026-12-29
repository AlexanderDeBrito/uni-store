import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import PedidoDoLiderPage from "@/app/solicitacao/[slug]/page"
import { acompanharPedido } from "@/lib/acompanhamento"
import { situacaoDaCampanha } from "@/lib/campanha"
import { db } from "@/lib/db"
import { MUITOS_ENVIOS } from "@/lib/envio-publico"
import { MAXIMO_DE_ALTERACOES, MAXIMO_DE_LINHAS } from "@/lib/pedido-lider"
import { enviarPedido, type PedidoDoLiderPayload } from "@/server/pedido-lider"
import { aprovarSolicitacao, cancelarSolicitacao } from "@/server/solicitacoes"
import { emOutroNavegador, limparCookies } from "./helpers/cabecalhos"
import {
  criarCongregacao,
  criarEvento,
  criarProduto,
  criarUsuario,
} from "./helpers/fabricas"
import { comoLider, configurarAreaPublica, lider, pedido } from "./helpers/lider"
import { comoUsuario } from "./helpers/sessao"

const ONTEM = new Date(Date.now() - 24 * 60 * 60 * 1000)
const AMANHA = new Date(Date.now() + 24 * 60 * 60 * 1000)

let admin: Awaited<ReturnType<typeof criarUsuario>>
let evento: Awaited<ReturnType<typeof criarEvento>>
let congregacao: Awaited<ReturnType<typeof criarCongregacao>>
let m: string
let g: string
let fora: string

beforeEach(async () => {
  configurarAreaPublica()
  admin = await criarUsuario({ papel: "ADMIN" })
  const { variacoes } = await criarProduto({
    usuarioId: admin.id,
    precoVenda: 4500,
    variacoes: [
      { cor: "Preta", tamanho: "M", quantidade: 2 },
      { cor: "Preta", tamanho: "G", quantidade: 0 },
      { cor: "Preta", tamanho: "GG", quantidade: 9 },
    ],
  })
  ;[m, g, fora] = variacoes.map((v) => v.id)
  evento = await criarEvento([m, g], {
    pedidoPublicado: true,
    pedidoAbreEm: ONTEM,
    pedidoFechaEm: AMANHA,
  })
  congregacao = await criarCongregacao()
  await comoLider(lider(1))
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const montar = (dados: Partial<PedidoDoLiderPayload> = {}) =>
  pedido({
    slug: evento.slug,
    congregacaoId: congregacao.id,
    itens: [
      { pessoaNome: "TESTE Ana", variacaoId: m, quantidade: 3 },
      { pessoaNome: "TESTE Bia", variacaoId: g, quantidade: 1 },
    ],
    ...dados,
  })
const enviar = (dados?: Partial<PedidoDoLiderPayload>) => enviarPedido(montar(dados))
const gravado = (n = 1) =>
  db.solicitacao.findUniqueOrThrow({
    where: {
      eventoId_googleSub: { eventoId: evento.id, googleSub: lider(n).sub },
    },
    include: {
      itens: { orderBy: { pessoaNome: "asc" } },
      historico: { orderBy: { criadoEm: "asc" } },
      emails: { orderBy: { criadoEm: "asc" } },
    },
  })

describe("envio", () => {
  it("grava protocolo, identidade, itens, preço do banco, histórico e e-mail", async () => {
    expect(await enviar()).toEqual({
      ok: true,
      message: "Pedido enviado!",
      codigo: "S-0001",
    })
    const s = await gravado()
    expect(s).toMatchObject({
      codigo: "S-0001",
      status: "ABERTA",
      solicitanteNome: lider(1).nome,
      solicitanteEmail: lider(1).email,
      liderTelefone: null,
      formaPagamento: "PIX",
      itens: [
        { pessoaNome: "TESTE Ana", variacaoId: m, quantidade: 3, precoUnitario: 4500 },
        { pessoaNome: "TESTE Bia", variacaoId: g, quantidade: 1, precoUnitario: 4500 },
      ],
      historico: [{ autor: "LIDER", statusPara: "ABERTA" }],
      emails: [{ tipo: "RECEBIDO", status: "PENDENTE", destinatario: lider(1).email }],
    })
    expect(s.tokenAcompanhamento).toMatch(/^[\w-]{43}$/)
    expect(await db.usuario.count()).toBe(1)
  })

  it("aceita acima do saldo e não prende estoque", async () => {
    expect((await enviar()).ok).toBe(true)
    expect(
      await db.variacao.findUniqueOrThrow({ where: { id: m } })
    ).toMatchObject({ estoqueAtual: 2, estoqueReservado: 0 })
  })

  it("dois envios simultâneos da mesma conta viram um pedido", async () => {
    const respostas = await Promise.all([enviar(), enviar(), enviar()])
    for (const r of respostas) expect(r).toMatchObject({ ok: true, codigo: respostas[0].codigo })
    expect(await db.solicitacao.count()).toBe(1)
    expect(await db.emailEnvio.count()).toBe(1)
    expect((await gravado()).itens).toHaveLength(2)
  })

  it("repetir depois devolve o mesmo protocolo e não altera nada", async () => {
    await enviar()
    const outro = await enviar({
      itens: [{ pessoaNome: "TESTE Outro", variacaoId: m, quantidade: 9 }],
    })
    expect(outro).toMatchObject({ ok: true, codigo: "S-0001" })
    expect(await gravado()).toMatchObject({ alteracoesLider: 0, itens: [{}, {}] })
  })

  it("contas diferentes em paralelo não colidem no protocolo", async () => {
    const respostas = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((n) =>
        emOutroNavegador(async () => {
          await comoLider(lider(n))
          return enviar()
        })
      )
    )
    expect(respostas.every((r) => r.ok)).toBe(true)
    expect(new Set(respostas.map((r) => r.codigo)).size).toBe(6)
    expect(await db.solicitacao.count()).toBe(6)
  })

  it.each<[string, () => Partial<PedidoDoLiderPayload>]>([
    ["quantidade zero", () => ({ itens: [{ pessoaNome: "T", variacaoId: m, quantidade: 0 }] })],
    ["quantidade fracionária", () => ({ itens: [{ pessoaNome: "T", variacaoId: m, quantidade: 1.5 }] })],
    ["quantidade acima de 999", () => ({ itens: [{ pessoaNome: "T", variacaoId: m, quantidade: 1000 }] })],
    ["peça fora da campanha", () => ({ itens: [{ pessoaNome: "T", variacaoId: fora, quantidade: 1 }] })],
    ["sem itens", () => ({ itens: [] })],
    ["linhas demais", () => ({
      itens: Array.from({ length: MAXIMO_DE_LINHAS + 1 }, () => ({
        pessoaNome: "T", variacaoId: m, quantidade: 1,
      })),
    })],
    ["congregação inexistente", () => ({ congregacaoId: "nao-existe" })],
    ["campo a mais (status)", () => ({ status: "APROVADA" }) as Partial<PedidoDoLiderPayload>],
    ["preço no item", () => {
      const item = { pessoaNome: "T", variacaoId: m, quantidade: 1, precoUnitario: 1 }
      return { itens: [item] }
    }],
  ])("recusa %s", async (_, dados) => {
    expect((await enviar(dados())).ok).toBe(false)
    expect(await db.solicitacao.count()).toBe(0)
  })

  it("recusa produto desativado e passa do teto de peças da campanha", async () => {
    await db.evento.update({ where: { id: evento.id }, data: { pedidoMaxPecas: 3 } })
    expect((await enviar()).message).toContain("até 3 peças")
    await db.evento.update({ where: { id: evento.id }, data: { pedidoMaxPecas: 4 } })
    await db.produto.updateMany({ data: { ativo: false } })
    expect((await enviar()).message).toContain("não está mais disponível")
    expect(await db.solicitacao.count()).toBe(0)
  })

  it("sem identificação, ou sem GOOGLE_CLIENT_ID, recusa", async () => {
    limparCookies()
    expect(await enviar()).toMatchObject({ ok: false, semIdentidade: true })
    await comoLider(lider(1))
    vi.stubEnv("GOOGLE_CLIENT_ID", "")
    expect(await enviar()).toEqual({
      ok: false,
      message: "Pedidos indisponíveis no momento.",
    })
    expect(await db.solicitacao.count()).toBe(0)
  })

  it("limita os envios por conta", async () => {
    for (let i = 0; i < 10; i++) expect((await enviar()).ok).toBe(true)
    expect(await enviar()).toEqual({ ok: false, message: MUITOS_ENVIOS })
  })

  it("erro inesperado vira mensagem genérica", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(db, "$transaction").mockRejectedValue(new Error("TESTE interno"))
    expect(await enviar()).toEqual({
      ok: false,
      message: "Não foi possível enviar. Tente novamente.",
    })
    expect(log).toHaveBeenCalledOnce()
  })
})

describe("campanha", () => {
  it.each([
    ["não publicada", { pedidoPublicado: false }, "não está recebendo"],
    ["que ainda não abriu", { pedidoAbreEm: AMANHA, pedidoFechaEm: null }, "abrem em"],
    ["com prazo vencido", { pedidoFechaEm: ONTEM, pedidoAbreEm: null }, "terminou em"],
    ["encerrada", { status: "ENCERRADO" as const }, "encerrada"],
  ])("%s recusa o envio", async (_, data, trecho) => {
    await db.evento.update({ where: { id: evento.id }, data })
    expect(await enviar()).toMatchObject({
      ok: false,
      message: expect.stringContaining(trecho),
    })
    expect(await db.solicitacao.count()).toBe(0)
  })

  it("link inexistente responde igual a não publicado", async () => {
    expect(situacaoDaCampanha(null)).toEqual(
      situacaoDaCampanha({ ...evento, pedidoPublicado: false })
    )
  })

  it("evento novo nasce sem link publicado", async () => {
    expect((await criarEvento()).pedidoPublicado).toBe(false)
  })
})

describe("alteração", () => {
  const mudado = (versao: number, quantidade: number) =>
    enviar({
      versao,
      itens: [{ pessoaNome: "TESTE Ana", variacaoId: m, quantidade }],
    })

  it("troca o conteúdo, conta e registra o antes e o depois", async () => {
    await enviar()
    await db.produto.updateMany({ data: { precoVenda: 5000 } })
    expect(await mudado(0, 5)).toMatchObject({ ok: true, codigo: "S-0001" })
    const s = await gravado()
    expect(s).toMatchObject({
      alteracoesLider: 1,
      itens: [{ quantidade: 5, precoUnitario: 5000 }],
      emails: [{ tipo: "RECEBIDO" }, { tipo: "ATUALIZADO" }],
    })
    expect(s.historico[1].descricao).toContain("Preta — M: 3 → 5")
    expect(s.historico[1].descricao).toContain("Preta — G: 1 → 0")
  })

  it("duplo clique altera uma vez; outra aba desatualizada é recusada", async () => {
    await enviar()
    const [a, b] = await Promise.all([mudado(0, 5), mudado(0, 5)])
    expect([a.ok, b.ok]).toEqual([true, true])
    expect(await gravado()).toMatchObject({ alteracoesLider: 1 })
    expect(await mudado(0, 7)).toMatchObject({
      ok: false,
      message: expect.stringContaining("outra aba"),
    })
  })

  it("é recusada depois de aprovado, cancelado, fora do prazo e no limite", async () => {
    await enviar()
    const { id } = await gravado()
    const recusa = async (trecho: string) => {
      expect(await mudado(0, 9)).toMatchObject({
        ok: false,
        message: expect.stringContaining(trecho),
      })
      expect((await gravado()).itens).toHaveLength(2)
    }

    await db.evento.update({ where: { id: evento.id }, data: { pedidoFechaEm: ONTEM } })
    await recusa("terminou em")
    await db.evento.update({ where: { id: evento.id }, data: { pedidoFechaEm: AMANHA } })

    await db.solicitacao.update({
      where: { id },
      data: { alteracoesLider: MAXIMO_DE_ALTERACOES },
    })
    await recusa("é o limite")
    await db.solicitacao.update({ where: { id }, data: { alteracoesLider: 0 } })

    comoUsuario(admin)
    expect((await aprovarSolicitacao(id, 0)).ok).toBe(true)
    await recusa("Aprovado")
    expect((await cancelarSolicitacao(id, "TESTE motivo")).ok).toBe(true)
    await recusa("cancelado")
  })

  it("um líder não alcança o pedido do outro", async () => {
    await enviar()
    await comoLider(lider(2))
    // O 2 não tem pedido: dizer que está alterando não o leva ao do 1.
    expect((await mudado(0, 9)).ok).toBe(false)
    expect(
      (await enviar({ itens: [{ pessoaNome: "TESTE Caio", variacaoId: g, quantidade: 2 }] })).codigo
    ).toBe("S-0002")
    expect(await gravado(1)).toMatchObject({ alteracoesLider: 0, itens: [{}, {}] })
    expect((await gravado(2)).itens).toMatchObject([{ pessoaNome: "TESTE Caio" }])
  })
})

describe("o que vai para o navegador", () => {
  const pagina = async () =>
    JSON.stringify(
      await PedidoDoLiderPage({ params: Promise.resolve({ slug: evento.slug }) })
    )

  it("antes do pré-login, só o nome da campanha", async () => {
    await enviar()
    limparCookies()
    const html = await pagina()
    expect(html).toContain(evento.nome)
    for (const dado of [congregacao.nome, congregacao.id, congregacao.lider, m, "S-0001", lider(1).email]) {
      expect(html).not.toContain(dado)
    }
  })

  it("depois, congregações sem o nome do líder e peças sem o saldo", async () => {
    const html = await pagina()
    expect(html).toContain(congregacao.nome)
    expect(html).toContain(m)
    expect(html).not.toContain(congregacao.lider)
    expect(html).not.toMatch(/estoque|disponivel/i)
  })

  it("não publicada não revela nem o nome", async () => {
    await db.evento.update({ where: { id: evento.id }, data: { pedidoPublicado: false } })
    expect(await pagina()).not.toContain(evento.nome)
  })

  it("sem GOOGLE_CLIENT_ID mostra que está indisponível", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "")
    const html = await pagina()
    expect(html).toContain("indisponíveis")
    expect(html).not.toContain(congregacao.nome)
  })

  it("cada líder vê só o próprio pedido", async () => {
    await enviar()
    expect(await pagina()).toContain("S-0001")
    await comoLider(lider(2))
    const html = await pagina()
    for (const dado of ["S-0001", "TESTE Ana", lider(1).email]) {
      expect(html).not.toContain(dado)
    }
  })
})

describe("acompanhamento", () => {
  const de = (ip: string) => new Headers({ "x-forwarded-for": ip })

  it("o token abre só o próprio pedido, sem dado pessoal", async () => {
    await enviar()
    await comoLider(lider(2))
    await enviar({ itens: [{ pessoaNome: "TESTE Caio", variacaoId: g, quantidade: 2 }] })

    const token = (await gravado(1)).tokenAcompanhamento ?? ""
    const visto = await acompanharPedido(token, de("203.0.113.9"))
    expect(visto).toMatchObject({
      codigo: "S-0001",
      rotulo: "Recebido",
      totalPecas: 4,
      total: 18000,
    })
    expect(JSON.stringify(visto)).not.toMatch(/S-0002|TESTE Ana|@exemplo|TESTE Líder/)
  })

  it("token errado, malformado e protocolo dão a mesma resposta vazia", async () => {
    await enviar()
    const { id, codigo, tokenAcompanhamento } = await gravado()
    const errado = (tokenAcompanhamento ?? "").split("").reverse().join("")
    for (const token of [errado, "", "x", codigo, id, "a".repeat(5000)]) {
      expect(await acompanharPedido(token, de("203.0.113.9"))).toBeNull()
    }
  })

  it("limita quem tenta adivinhar; quem acerta não gasta tentativa", async () => {
    await enviar()
    const token = (await gravado()).tokenAcompanhamento ?? ""
    for (let i = 0; i < 45; i++) {
      expect(await acompanharPedido(token, de("203.0.113.8"))).toMatchObject({ codigo: "S-0001" })
    }
    for (let i = 0; i < 40; i++) await acompanharPedido("x", de("203.0.113.9"))
    expect(await acompanharPedido(token, de("203.0.113.9"))).toBe("MUITAS_TENTATIVAS")
  })
})
