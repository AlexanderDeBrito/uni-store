import type { Prisma } from "@prisma/client"
import { descreverItem } from "@/lib/estoque-preso"

/** O que um pedido precisa trazer do banco para virar resumo. */
export const INCLUIR_NO_RESUMO = {
  evento: { select: { nome: true, slug: true } },
  congregacao: {
    select: { nome: true, setor: { select: { nome: true } } },
  },
  venda: { select: { total: true } },
  itens: {
    include: {
      variacao: { include: { produto: { select: { nome: true } } } },
    },
  },
} satisfies Prisma.SolicitacaoInclude

export type PedidoParaResumo = Prisma.SolicitacaoGetPayload<{
  include: typeof INCLUIR_NO_RESUMO
}>

export type LinhaDoResumo = {
  descricao: string
  quantidade: number
  /** Quanto saiu na entrega; null enquanto não foi entregue. */
  entregue: number | null
  /** Centavos; null quando o preço da época não é conhecido. */
  subtotal: number | null
}

/**
 * Peças somadas por modelo/cor/tamanho, sem o nome de quem vai usar: é o que vai
 * para o e-mail e para o acompanhamento.
 */
export function resumirItens(itens: PedidoParaResumo["itens"]): {
  linhas: LinhaDoResumo[]
  totalPecas: number
  total: number | null
} {
  const porVariacao = new Map<string, LinhaDoResumo>()
  for (const i of itens) {
    const linha = porVariacao.get(i.variacaoId) ?? {
      descricao: descreverItem(i.variacao),
      quantidade: 0,
      entregue: null,
      subtotal: 0,
    }
    linha.quantidade += i.quantidade
    if (i.quantidadeEntregue !== null) {
      linha.entregue = (linha.entregue ?? 0) + i.quantidadeEntregue
    }
    linha.subtotal =
      linha.subtotal === null || i.precoUnitario === null
        ? null
        : linha.subtotal + i.precoUnitario * i.quantidade
    porVariacao.set(i.variacaoId, linha)
  }
  const linhas = [...porVariacao.values()].sort((a, b) =>
    a.descricao.localeCompare(b.descricao, "pt-BR")
  )
  return {
    linhas,
    totalPecas: linhas.reduce((acc, l) => acc + l.quantidade, 0),
    total: linhas.reduce<number | null>(
      (acc, l) =>
        acc === null || l.subtotal === null ? null : acc + l.subtotal,
      0
    ),
  }
}
