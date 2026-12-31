import { randomUUID } from "node:crypto"
import { beforeEach, describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { registrarAjuste, registrarEntrada } from "@/server/estoque"
import { cancelarPedido, confirmarRecebimento, criarPedido } from "@/server/pedidos-producao"
import { criarModelo, criarProduto, criarUsuario } from "./helpers/fabricas"
import { comoUsuario } from "./helpers/sessao"

/**
 * Comportamento anterior à contagem por recebimento, escrito e rodado contra o
 * código antigo. Só o adaptador `receber` mudou com a nova assinatura.
 */

const inicial = { ok: false }
let admin: Awaited<ReturnType<typeof criarUsuario>>
let modeloId: string

beforeEach(async () => {
  admin = await criarUsuario({ papel: "ADMIN" })
  modeloId = (await criarModelo()).id
  comoUsuario(admin)
})

function formulario(campos: Record<string, string>) {
  const dados = new FormData()
  for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
  return dados
}

async function novoPedido(quantidades: Record<string, number>) {
  const res = await criarPedido(
    inicial,
    formulario({
      identificacao: "TESTE Lote",
      dataPedido: "2030-01-01",
      dataPrevisaoEntrega: "2030-01-10",
      precoPorPeca: "20,00",
      precoVendaSugerido: "50,00",
      itens: JSON.stringify(
        Object.entries(quantidades).map(([tamanho, quantidadePedida]) => ({
          modeloId,
          cor: "Preta",
          tamanho,
          quantidadePedida,
        }))
      ),
    })
  )
  expect(res).toMatchObject({ ok: true })
  return db.pedidoProducao.findFirstOrThrow({ include: { itens: true } })
}

type Pedido = Awaited<ReturnType<typeof novoPedido>>

/** Recebe agora, além do que já tinha chegado. */
async function receber(pedido: Pedido, agora: Record<string, number>) {
  return confirmarRecebimento({
    pedidoId: pedido.id,
    chaveIdempotencia: randomUUID(),
    recebimentosVistos: await db.recebimento.count({ where: { pedidoId: pedido.id } }),
    itens: pedido.itens.map((i) => ({
      itemId: i.id,
      boa: agora[i.tamanho] ?? 0,
      avariada: 0,
    })),
  })
}

const status = async () => (await db.pedidoProducao.findFirstOrThrow()).status

describe("recebimento", () => {
  it("cria produto e variação que ainda não existem, com custo e preço do pedido", async () => {
    const pedido = await novoPedido({ M: 3 })
    expect(await receber(pedido, { M: 3 })).toMatchObject({ ok: true })

    expect(
      await db.produto.findFirstOrThrow({ include: { variacoes: true } })
    ).toMatchObject({
      modeloId,
      categoria: "VESTUARIO",
      precoVenda: 5000,
      custoReferencia: 2000,
      variacoes: [{ cor: "Preta", tamanho: "M", estoqueAtual: 3, estoqueReservado: 0 }],
    })
    expect(await db.movimentacaoEstoque.findMany()).toMatchObject([
      {
        tipo: "ENTRADA",
        origem: "PRODUCAO",
        quantidade: 3,
        custoUnitario: 2000,
        pedidoId: pedido.id,
        usuarioId: admin.id,
      },
    ])
    expect(await status()).toBe("RECEBIDO")
  })

  it("soma na variação existente e lança só o que chegou em cada vez", async () => {
    const produto = await criarProduto({
      usuarioId: admin.id,
      modeloId,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    const pedido = await novoPedido({ M: 10 })

    expect(await receber(pedido, { M: 4 })).toMatchObject({ ok: true })
    expect(await status()).toBe("RECEBIDO_PARCIAL")
    expect(await receber(pedido, { M: 6 })).toMatchObject({ ok: true })
    expect(await status()).toBe("RECEBIDO")

    expect(await db.produto.count()).toBe(1)
    expect(
      await db.variacao.findUniqueOrThrow({ where: { id: produto.variacoes[0].id } })
    ).toMatchObject({ estoqueAtual: 15 })
    const entradas = await db.movimentacaoEstoque.findMany({
      where: { pedidoId: pedido.id },
      orderBy: { criadoEm: "asc" },
    })
    expect(entradas.map((m) => m.quantidade)).toEqual([4, 6])
  })

  it("pedido cancelado não recebe; pedido com peça recebida não cancela", async () => {
    const pedido = await novoPedido({ M: 2 })
    expect(await receber(pedido, { M: 1 })).toMatchObject({ ok: true })
    expect(await cancelarPedido(pedido.id)).toMatchObject({ ok: false })
    expect(await status()).toBe("RECEBIDO_PARCIAL")

    await db.pedidoProducao.update({
      where: { id: pedido.id },
      data: { status: "CANCELADO" },
    })
    expect(await receber(pedido, { M: 1 })).toMatchObject({ ok: false })
    expect(await db.movimentacaoEstoque.count()).toBe(1)
  })
})

describe("entrada e ajuste manuais", () => {
  it("mexem no saldo e deixam movimentação com responsável", async () => {
    const produto = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    const variacaoId = produto.variacoes[0].id
    const saldo = async () =>
      (await db.variacao.findUniqueOrThrow({ where: { id: variacaoId } })).estoqueAtual

    const entrada = { variacaoId, quantidade: "4", custoUnitario: "12,50", data: "2030-01-05" }
    expect(await registrarEntrada(inicial, formulario(entrada))).toMatchObject({ ok: true })
    expect(await saldo()).toBe(9)

    const ajuste = { variacaoId, quantidade: "9", observacao: "TESTE contagem" }
    expect(
      await registrarAjuste(inicial, formulario({ ...ajuste, tipo: "AJUSTE_SAIDA" }))
    ).toMatchObject({ ok: true })
    expect(await saldo()).toBe(0)
    expect(
      await registrarAjuste(inicial, formulario({ ...ajuste, tipo: "AJUSTE_SAIDA" }))
    ).toMatchObject({ ok: false })
    expect(
      await registrarAjuste(inicial, formulario({ ...ajuste, tipo: "AJUSTE_ENTRADA" }))
    ).toMatchObject({ ok: true })
    expect(await saldo()).toBe(9)

    expect(
      await db.movimentacaoEstoque.findMany({
        where: { variacaoId },
        orderBy: { criadoEm: "asc" },
        skip: 1,
        select: { tipo: true, origem: true, quantidade: true, custoUnitario: true, usuarioId: true },
      })
    ).toEqual([
      { tipo: "ENTRADA", origem: "PRODUCAO", quantidade: 4, custoUnitario: 1250, usuarioId: admin.id },
      { tipo: "AJUSTE_SAIDA", origem: "AJUSTE_MANUAL", quantidade: 9, custoUnitario: null, usuarioId: admin.id },
      { tipo: "AJUSTE_ENTRADA", origem: "AJUSTE_MANUAL", quantidade: 9, custoUnitario: null, usuarioId: admin.id },
    ])
  })
})
