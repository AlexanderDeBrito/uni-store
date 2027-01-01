import { formatarBRL } from "@/lib/money"

/** Preço de um produto: o do cartão e Pix e, se houver, um próprio no dinheiro. */
export type Precos = { precoVenda: number; precoDinheiro: number | null }

/**
 * O preço do dinheiro só vale quando a venda inteira é paga em dinheiro. Com
 * parte no cartão ou no Pix, vale o preço de cartão e Pix.
 */
export function soEmDinheiro(pagamentos: { forma: string }[]): boolean {
  return pagamentos.length > 0 && pagamentos.every((p) => p.forma === "DINHEIRO")
}

export function precoNaForma(
  { precoVenda, precoDinheiro }: Precos,
  emDinheiro: boolean
): number {
  return emDinheiro ? (precoDinheiro ?? precoVenda) : precoVenda
}

/**
 * Preço de um item já vendido quando a venda é corrigida. Fica o da época; só
 * acompanha a troca da forma de pagamento se ele ainda for o preço do produto.
 */
export function precoNaCorrecao(
  gravado: number,
  produto: Precos,
  eraEmDinheiro: boolean,
  emDinheiro: boolean
): number {
  return gravado === precoNaForma(produto, eraEmDinheiro)
    ? precoNaForma(produto, emDinheiro)
    : gravado
}

/** Quanto falta na forma escolhida, já pelo preço que passa a valer com ela. */
export function restanteNaForma(
  forma: string,
  pagamentos: { forma: string; valor: number }[],
  totalNaForma: (emDinheiro: boolean) => number
): number {
  const outros = pagamentos.filter((p) => p.forma !== forma)
  return (
    totalNaForma(soEmDinheiro([...outros, { forma }])) -
    outros.reduce((acc, p) => acc + p.valor, 0)
  )
}

/** "R$ 95,00" ou "R$ 95,00 (R$ 90,00 no dinheiro)". */
export function descreverPrecos({ precoVenda, precoDinheiro }: Precos): string {
  if (precoDinheiro === null || precoDinheiro === precoVenda) {
    return formatarBRL(precoVenda)
  }
  return `${formatarBRL(precoVenda)} (${formatarBRL(precoDinheiro)} no dinheiro)`
}