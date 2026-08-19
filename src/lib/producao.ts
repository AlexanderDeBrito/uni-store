import { descreverVariacao } from "@/lib/produto"

/**
 * Consolidação de solicitações nominais em itens de produção.
 *
 * A solicitação é por variação (produto + cor + tamanho); o pedido de produção
 * é por **modelo** + cor + tamanho. A conversão passa pelo `modeloId` do
 * produto — e é por isso que nem tudo é produzível: produto sem modelo
 * (institucional, alimento) não tem como virar item de pedido.
 */

export type ItemSolicitado = {
  variacaoId: string
  quantidade: number
  variacao: {
    cor: string
    tamanho: string
    produto: { nome: string; modeloId: string | null; precoVenda: number }
  }
}

export type ItemProducao = {
  modeloId: string
  cor: string
  tamanho: string
  quantidadePedida: number
  /** Só para exibição — o pedido guarda modelo, não produto. */
  rotulo: string
  precoVenda: number
}

export type Consolidacao = {
  itens: ItemProducao[]
  /** Peças pedidas que não podem virar item de produção, com o motivo. */
  naoProduziveis: { rotulo: string; quantidade: number; motivo: string }[]
  totalPecas: number
  /** Preço de venda mais frequente entre as peças — sugestão para o pedido. */
  precoVendaSugerido: number | null
}

export function consolidarParaProducao(
  solicitacoes: { itens: ItemSolicitado[] }[]
): Consolidacao {
  const porChave = new Map<string, ItemProducao>()
  const bloqueadas = new Map<string, { rotulo: string; quantidade: number; motivo: string }>()

  for (const s of solicitacoes) {
    for (const i of s.itens) {
      const { cor, tamanho, produto } = i.variacao
      const rotulo = `${produto.nome} ${descreverVariacao({ cor, tamanho })}`

      if (!produto.modeloId) {
        const atual = bloqueadas.get(i.variacaoId) ?? {
          rotulo,
          quantidade: 0,
          motivo: "produto sem modelo cadastrado",
        }
        atual.quantidade += i.quantidade
        bloqueadas.set(i.variacaoId, atual)
        continue
      }

      // Cor/tamanho seguem exatamente como estão na variação, inclusive vazios:
      // é o que faz o recebimento reencontrar a variação certa depois.
      const chave = `${produto.modeloId}|${cor}|${tamanho}`
      const atual = porChave.get(chave) ?? {
        modeloId: produto.modeloId,
        cor,
        tamanho,
        quantidadePedida: 0,
        rotulo,
        precoVenda: produto.precoVenda,
      }
      atual.quantidadePedida += i.quantidade
      porChave.set(chave, atual)
    }
  }

  const itens = [...porChave.values()].sort((a, b) =>
    a.rotulo.localeCompare(b.rotulo, "pt-BR")
  )

  // Moda dos preços, ponderada pela quantidade.
  const peso = new Map<number, number>()
  for (const i of itens) {
    peso.set(i.precoVenda, (peso.get(i.precoVenda) ?? 0) + i.quantidadePedida)
  }
  const precoVendaSugerido =
    [...peso.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

  return {
    itens,
    naoProduziveis: [...bloqueadas.values()],
    totalPecas: itens.reduce((acc, i) => acc + i.quantidadePedida, 0),
    precoVendaSugerido,
  }
}
