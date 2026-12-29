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

/** Mensagem para a tela interna. O inesperado vira genérica e vai para o log. */
export function mensagemDeFalha(e: unknown, acao: string): string {
  if (e instanceof ErroDeNegocio) return e.message
  const { name, code } = e as { name?: string; code?: string }
  console.error(`[${acao}]`, name, code)
  return "Não foi possível concluir. Nada foi gravado; tente novamente."
}
