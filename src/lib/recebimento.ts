import type { Prisma } from "@prisma/client"
import { acharVariacao, chaveDaCor, padronizarCores } from "@/lib/cores"

type Tx = Prisma.TransactionClient

/** Trava o pedido até o fim da transação: contagens e mudanças entram em fila. */
export async function travarPedido(tx: Tx, pedidoId: string): Promise<boolean> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PedidoProducao" WHERE "id" = ${pedidoId} FOR UPDATE
  `
  return linhas.length > 0
}

export type EntradaDeProducao = {
  modeloId: string
  cor: string
  tamanho: string
  quantidade: number // só peças boas
  custoUnitario: number
}

/**
 * Lança no estoque as peças boas de um recebimento, cada uma com a movimentação
 * ligada ao recebimento e ao pedido. Produto e variação que ainda não existem
 * são criados; a cor é reconhecida em qualquer grafia.
 *
 * Devolve quantos produtos nasceram sem preço de venda.
 */
export async function lancarEntradas(
  tx: Tx,
  entradas: EntradaDeProducao[],
  origem: {
    pedidoId: string
    recebimentoId: string
    usuarioId: string
    observacao: string
    precoVendaSugerido: number | null
  }
): Promise<{ semPreco: number }> {
  if (entradas.length === 0) return { semPreco: 0 }

  // Dois pedidos do mesmo modelo ao mesmo tempo criariam o produto duas vezes.
  const modeloIds = [...new Set(entradas.map((e) => e.modeloId))]
  await tx.$queryRaw`
    SELECT "id" FROM "Modelo" WHERE "id" = ANY(${modeloIds}) ORDER BY "id" FOR UPDATE
  `
  const nomeDaCor = await padronizarCores(tx, entradas.map((e) => e.cor))

  let semPreco = 0
  const lancamentos: (EntradaDeProducao & { variacaoId: string })[] = []
  for (const entrada of entradas) {
    const variacao = await acharOuCriar(entrada)
    lancamentos.push({ ...entrada, variacaoId: variacao.id })
  }

  // Na mesma ordem em que a venda trava as variações, para não haver impasse.
  lancamentos.sort((a, b) => (a.variacaoId < b.variacaoId ? -1 : 1))
  for (const { variacaoId, quantidade, custoUnitario } of lancamentos) {
    await tx.variacao.update({
      where: { id: variacaoId },
      data: { estoqueAtual: { increment: quantidade } },
    })
    await tx.movimentacaoEstoque.create({
      data: {
        variacaoId,
        tipo: "ENTRADA",
        origem: "PRODUCAO",
        quantidade,
        custoUnitario,
        pedidoId: origem.pedidoId,
        recebimentoId: origem.recebimentoId,
        observacao: origem.observacao,
        usuarioId: origem.usuarioId,
      },
    })
  }
  return { semPreco }

  async function acharOuCriar(entrada: EntradaDeProducao) {
    const produtos = await tx.produto.findMany({
      where: { modeloId: entrada.modeloId },
      include: { variacoes: { orderBy: { id: "asc" } } },
      orderBy: { criadoEm: "asc" },
    })
    for (const p of produtos) {
      const existente = acharVariacao(p.variacoes, entrada)
      if (existente) return existente
    }

    let produto = produtos[0]
    if (!produto) {
      const modelo = await tx.modelo.findUniqueOrThrow({
        where: { id: entrada.modeloId },
      })
      if (!origem.precoVendaSugerido) semPreco++
      produto = await tx.produto.create({
        data: {
          nome: modelo.nome,
          categoria: "VESTUARIO",
          modeloId: entrada.modeloId,
          precoVenda: origem.precoVendaSugerido ?? 0,
          custoReferencia: entrada.custoUnitario,
        },
        include: { variacoes: true },
      })
    }
    // A grafia que o produto já usa vence a geral.
    const doProduto = produto.variacoes.find(
      (v) => chaveDaCor(v.cor) === chaveDaCor(entrada.cor)
    )
    return tx.variacao.create({
      data: {
        produtoId: produto.id,
        cor: doProduto?.cor ?? nomeDaCor(entrada.cor),
        tamanho: entrada.tamanho,
      },
    })
  }
}
