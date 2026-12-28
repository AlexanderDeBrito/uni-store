/**
 * Erro com mensagem escrita para quem está usando a tela. Nas rotas públicas só
 * este tipo chega ao visitante; qualquer outro vira mensagem genérica.
 */
export class ErroDeNegocio extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = "ErroDeNegocio"
  }
}
