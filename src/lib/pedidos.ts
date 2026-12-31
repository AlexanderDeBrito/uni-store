import type { StatusPedidoProducao } from "@prisma/client"
import { STATUS_PEDIDO } from "@/lib/constantes"
import { ErroDeNegocio } from "@/lib/erros"

/** Para onde cada pedido pode ir. O que não está aqui é recusado no servidor. */
const PASSAGENS: Record<StatusPedidoProducao, readonly StatusPedidoProducao[]> = {
  ENCOMENDADO: ["EM_PRODUCAO", "RECEBIDO_PARCIAL", "RECEBIDO", "CANCELADO"],
  EM_PRODUCAO: ["RECEBIDO_PARCIAL", "RECEBIDO", "CANCELADO"],
  // Já chegou peça: não cancela mais, só completa ou encerra com falta.
  RECEBIDO_PARCIAL: ["RECEBIDO_PARCIAL", "RECEBIDO", "ENCERRADO"],
  RECEBIDO: [],
  ENCERRADO: [],
  CANCELADO: [],
}

export function podePassar(
  de: StatusPedidoProducao,
  para: StatusPedidoProducao
): boolean {
  return PASSAGENS[de].includes(para)
}

export function exigirPassagem(
  de: StatusPedidoProducao,
  para: StatusPedidoProducao
) {
  if (podePassar(de, para)) return
  if (de === "RECEBIDO_PARCIAL" && para === "CANCELADO") {
    throw new ErroDeNegocio(
      "Não é possível cancelar: já houve recebimento. Encerre o pedido com falta."
    )
  }
  if (para === "ENCERRADO" && PASSAGENS[de].includes("CANCELADO")) {
    throw new ErroDeNegocio(
      "Nada foi recebido ainda: em vez de encerrar com falta, cancele o pedido."
    )
  }
  throw new ErroDeNegocio(
    `Este pedido está como "${STATUS_PEDIDO[de]}" e não pode passar para "${STATUS_PEDIDO[para]}".`
  )
}

/** Preço do item; os sem preço próprio usam o do pedido. */
export function precoDoItem(
  item: { precoUnitario: number | null },
  pedido: { precoPorPeca: number }
): number {
  return item.precoUnitario ?? pedido.precoPorPeca
}

/** Quanto desta contagem passa do que foi pedido. */
export function calcularSobra(item: {
  pedida: number
  jaRecebida: number
  boa: number
}): number {
  return Math.max(0, item.boa - Math.max(0, item.pedida - item.jaRecebida))
}
