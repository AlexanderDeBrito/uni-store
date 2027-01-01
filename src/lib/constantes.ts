import type {
  OrigemMovimentacao,
  StatusPedidoProducao,
  StatusReserva,
  TipoMovimentacao,
} from "@prisma/client"
import { inicioDeHoje } from "@/lib/data"

export const TAMANHOS = [
  "PP",
  "P",
  "M",
  "G",
  "GG",
  "XG",
  "XXG",
  "G1",
  "G2",
  "G3",
  "G4",
  "G5",
  "Único",
] as const

export const FORMAS_PAGAMENTO = [
  { value: "CARTAO", label: "Cartão" },
  { value: "PIX", label: "Pix" },
  { value: "DINHEIRO", label: "Dinheiro" },
] as const

export function labelFormaPagamento(value: string): string {
  return FORMAS_PAGAMENTO.find((f) => f.value === value)?.label ?? value
}

export const STATUS_EVENTO = {
  PLANEJADO: "Planejado",
  ATIVO: "Ativo",
  ENCERRADO: "Encerrado",
} as const

export const STATUS_RESERVA = {
  RESERVADA: "Reservada",
  RETIRADA: "Retirada",
  CANCELADA: "Cancelada",
  INADIMPLENTE: "Não retirada",
  EXPIRADA: "Expirada",
} as const satisfies Record<StatusReserva, string>

/** A diferença entre os dois links, igual em todas as telas da equipe. */
export const O_QUE_E = {
  pedido:
    "Pedido do líder é encomenda para produzir: não prende estoque, e a baixa acontece na entrega.",
  reserva:
    "Reserva de evento separa peça que já existe: prende o estoque até a retirada, que é quando a pessoa paga.",
} as const

export const STATUS_PEDIDO = {
  ENCOMENDADO: "Encomendado",
  EM_PRODUCAO: "Em produção",
  RECEBIDO_PARCIAL: "Recebido parcial",
  RECEBIDO: "Recebido",
  ENCERRADO: "Encerrado com falta",
  CANCELADO: "Cancelado",
} as const

/** Pedidos que ainda esperam peça. */
export const PEDIDO_ABERTO: StatusPedidoProducao[] = [
  "ENCOMENDADO",
  "EM_PRODUCAO",
  "RECEBIDO_PARCIAL",
]

/** Um pedido está atrasado se o dia previsto já passou e ainda falta peça. */
export function pedidoAtrasado(pedido: {
  status: StatusPedidoProducao
  dataPrevisaoEntrega: Date
}): boolean {
  return (
    PEDIDO_ABERTO.includes(pedido.status) &&
    pedido.dataPrevisaoEntrega < inicioDeHoje()
  )
}

/** Tamanho mínimo da senha escolhida pela pessoa. */
export const SENHA_MINIMA = 10

export const PAPEIS = {
  ADMIN: "Administrador",
  OPERADOR: "Operador",
} as const

export const TIPOS_MOVIMENTACAO: Record<
  TipoMovimentacao,
  { label: string; entrada: boolean }
> = {
  ENTRADA: { label: "Entrada", entrada: true },
  AJUSTE_ENTRADA: { label: "Ajuste (+)", entrada: true },
  SAIDA: { label: "Saída", entrada: false },
  AJUSTE_SAIDA: { label: "Ajuste (−)", entrada: false },
}

export const ORIGENS_MOVIMENTACAO: Record<OrigemMovimentacao, string> = {
  PRODUCAO: "Produção",
  ESTOQUE_INICIAL: "Estoque inicial",
  AJUSTE_MANUAL: "Ajuste manual",
  VENDA: "Venda",
  EDICAO_VENDA: "Edição de venda",
  EXCLUSAO_VENDA: "Exclusão de venda",
  VENDA_RESERVA: "Retirada de reserva",
  RETIRADA_RESERVA: "Retirada de reserva (antiga)",
  CANCELAMENTO_RESERVA: "Cancelamento de reserva",
}
