import type { StatusSolicitacao } from "@prisma/client"
import { ErroDeNegocio } from "@/lib/erros"

/** Os mesmos nomes para a equipe, para o líder e nos e-mails. */
export const STATUS_SOLICITACAO: Record<StatusSolicitacao, string> = {
  ABERTA: "Recebido",
  APROVADA: "Aprovado",
  EM_PRODUCAO: "Em produção",
  PRONTA: "Pronto para retirada",
  ATENDIDA: "Entregue",
  CANCELADA: "Cancelado",
}

/** Na ordem em que o pedido anda. */
export const ORDEM_DOS_STATUS: StatusSolicitacao[] = [
  "ABERTA",
  "APROVADA",
  "EM_PRODUCAO",
  "PRONTA",
  "ATENDIDA",
  "CANCELADA",
]

/** Para onde cada pedido pode ir. O que não está aqui é recusado no servidor. */
const PASSAGENS: Record<StatusSolicitacao, readonly StatusSolicitacao[]> = {
  ABERTA: ["APROVADA", "CANCELADA"],
  // Direto para pronto quando as peças já estão em estoque.
  APROVADA: ["EM_PRODUCAO", "PRONTA", "CANCELADA"],
  EM_PRODUCAO: ["PRONTA", "CANCELADA"],
  PRONTA: ["ATENDIDA", "CANCELADA"],
  ATENDIDA: [],
  CANCELADA: [],
}

export function podeMudarStatus(
  de: StatusSolicitacao,
  para: StatusSolicitacao
): boolean {
  return PASSAGENS[de].includes(para)
}

export function exigirMudancaDeStatus(
  de: StatusSolicitacao,
  para: StatusSolicitacao
) {
  if (podeMudarStatus(de, para)) return
  throw new ErroDeNegocio(
    `Este pedido está como "${STATUS_SOLICITACAO[de]}" e não pode passar para "${STATUS_SOLICITACAO[para]}".`
  )
}
