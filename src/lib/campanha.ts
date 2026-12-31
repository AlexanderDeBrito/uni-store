import type { Evento } from "@prisma/client"
import { formatarDataHora } from "@/lib/data"

/** O que decide se o link do líder aceita pedido. */
export type JanelaDaCampanha = Pick<
  Evento,
  "status" | "pedidoPublicado" | "pedidoAbreEm" | "pedidoFechaEm"
>

export type SituacaoDaCampanha =
  | { aberta: true }
  | {
      aberta: false
      motivo: "NAO_PUBLICADA" | "NAO_ABRIU" | "ENCERRADA"
      titulo: string
      texto: string
    }

/** Mesma resposta para link inexistente e campanha não publicada. */
export const LINK_INDISPONIVEL = {
  aberta: false,
  motivo: "NAO_PUBLICADA",
  titulo: "Link indisponível",
  texto:
    "Este link não está recebendo pedidos. Confira o endereço com quem enviou.",
} as const satisfies SituacaoDaCampanha

export function situacaoDaCampanha(
  evento: JanelaDaCampanha | null,
  agora = new Date()
): SituacaoDaCampanha {
  if (!evento?.pedidoPublicado) return LINK_INDISPONIVEL

  const { status, pedidoAbreEm, pedidoFechaEm } = evento
  if (pedidoFechaEm && pedidoFechaEm <= agora) {
    return {
      aberta: false,
      motivo: "ENCERRADA",
      titulo: "Pedidos encerrados",
      texto: `O prazo para pedidos terminou em ${formatarDataHora(pedidoFechaEm)}.`,
    }
  }
  if (status === "ENCERRADO") {
    return {
      aberta: false,
      motivo: "ENCERRADA",
      titulo: "Pedidos encerrados",
      texto: "Esta campanha já foi encerrada.",
    }
  }
  if (pedidoAbreEm && pedidoAbreEm > agora) {
    return {
      aberta: false,
      motivo: "NAO_ABRIU",
      titulo: "Pedidos ainda não abertos",
      texto: `Os pedidos abrem em ${formatarDataHora(pedidoAbreEm)}.`,
    }
  }
  return { aberta: true }
}
