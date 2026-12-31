/**
 * Páginas abertas por link (reserva, pedido do líder, comprovante) são
 * desenhadas só no claro: cartão branco sobre fundo preto. Quem usa o painel no
 * tema escuro e abre o link no mesmo navegador veria texto claro no branco.
 */
export function temaFixo(caminho: string): "light" | undefined {
  return /^\/(r|solicitacao|pedido)\//.test(caminho) ? "light" : undefined
}
