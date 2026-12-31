export type Tamanho = { largura: number; altura: number }
export type Caixa = Tamanho & { x: number; y: number }

const MARGEM = 12 // do cartão até a borda da tela
const VAO = 16 // entre o destaque e o cartão
const FOLGA = 8 // do elemento até a borda do destaque

const limitar = (valor: number, minimo: number, maximo: number) =>
  Math.max(minimo, Math.min(valor, maximo))

/**
 * Onde ficam o destaque e o cartão. O cartão vai para o primeiro lado em que
 * cabe inteiro; se não couber em nenhum (alvo maior que a tela do celular), fica
 * embaixo e o destaque é cortado antes dele.
 */
export function posicionar(
  alvo: Caixa | null,
  cartao: Tamanho,
  tela: Tamanho
): { destaque: Caixa | null; cartao: { x: number; y: number } } {
  const maxX = Math.max(MARGEM, tela.largura - cartao.largura - MARGEM)
  const maxY = Math.max(MARGEM, tela.altura - cartao.altura - MARGEM)
  if (!alvo) {
    return {
      destaque: null,
      cartao: {
        x: limitar((tela.largura - cartao.largura) / 2, MARGEM, maxX),
        y: limitar((tela.altura - cartao.altura) / 2, MARGEM, maxY),
      },
    }
  }

  const x = limitar(alvo.x - FOLGA, 4, tela.largura - 4)
  const y = limitar(alvo.y - FOLGA, 4, tela.altura - 4)
  const destaque = {
    x,
    y,
    largura: limitar(alvo.x + alvo.largura + FOLGA, x, tela.largura - 4) - x,
    altura: limitar(alvo.y + alvo.altura + FOLGA, y, tela.altura - 4) - y,
  }
  const direita = destaque.x + destaque.largura + VAO
  const abaixo = destaque.y + destaque.altura + VAO
  const acima = destaque.y - VAO - cartao.altura
  const esquerda = destaque.x - VAO - cartao.largura
  const aoLado = limitar(
    destaque.y + (destaque.altura - cartao.altura) / 2,
    MARGEM,
    maxY
  )
  const alinhado = limitar(destaque.x, MARGEM, maxX)

  if (direita <= maxX) return { destaque, cartao: { x: direita, y: aoLado } }
  if (abaixo <= maxY) return { destaque, cartao: { x: alinhado, y: abaixo } }
  if (acima >= MARGEM) return { destaque, cartao: { x: alinhado, y: acima } }
  if (esquerda >= MARGEM) return { destaque, cartao: { x: esquerda, y: aoLado } }
  return {
    destaque: {
      ...destaque,
      altura: Math.max(0, Math.min(destaque.altura, maxY - VAO - destaque.y)),
    },
    cartao: { x: alinhado, y: maxY },
  }
}