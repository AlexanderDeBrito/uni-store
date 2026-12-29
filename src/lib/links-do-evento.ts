import type { Evento } from "@prisma/client"
import { situacaoDaCampanha } from "@/lib/campanha"
import { formatarDataHora } from "@/lib/data"
import { situacaoDaReserva } from "@/lib/reservas"

/** Situação de cada link público, para a equipe: abre ou não, e o que falta. */
export type LinkDoEvento = {
  estado: "ABERTO" | "FECHADO" | "NAO_PUBLICADO"
  texto: string
}

const NAO_PUBLICADO: LinkDoEvento = {
  estado: "NAO_PUBLICADO",
  texto: "Quem abrir o endereço vê “link indisponível”.",
}
const SEM_PECAS: LinkDoEvento = {
  estado: "FECHADO",
  texto: "Publicado, mas sem peças para escolher. Marque em Editar, aba Peças.",
}

export function linkDoLider(evento: Evento, pecas: number): LinkDoEvento {
  if (!evento.pedidoPublicado) return NAO_PUBLICADO
  const campanha = situacaoDaCampanha(evento)
  if (!campanha.aberta) {
    return { estado: "FECHADO", texto: `Publicado, mas fechado. ${campanha.texto}` }
  }
  if (pecas === 0) return SEM_PECAS
  const { pedidoFechaEm, pedidoMaxPecas } = evento
  return {
    estado: "ABERTO",
    texto: juntar([
      pedidoFechaEm ? `Até ${formatarDataHora(pedidoFechaEm)}` : "Sem prazo para fechar",
      pedidoMaxPecas && `máximo de ${pedidoMaxPecas} peça(s) por pedido`,
    ]),
  }
}

export function linkDeReserva(evento: Evento, pecas: number): LinkDoEvento {
  if (!evento.reservaPublicada) return NAO_PUBLICADO
  const reserva = situacaoDaReserva(evento)
  if (!reserva.aberta) {
    return {
      estado: "FECHADO",
      texto:
        reserva.motivo === "NAO_ABRIU"
          ? "Publicado, mas o evento ainda está Planejado. Mude o status para Ativo para abrir."
          : `Publicado, mas fechado. ${reserva.texto}`,
    }
  }
  if (pecas === 0) return SEM_PECAS
  const { prazoReserva, reservaMaxPecas, reservaExpiraHoras } = evento
  return {
    estado: "ABERTO",
    texto: juntar([
      prazoReserva
        ? `Até ${formatarDataHora(prazoReserva)}`
        : "Sem prazo, fecha no fim do evento",
      reservaMaxPecas
        ? `máximo de ${reservaMaxPecas} peça(s) por telefone`
        : "sem limite por telefone",
      reservaExpiraHoras
        ? `retirar em até ${reservaExpiraHoras} h`
        : "retirar até o fim do evento",
    ]),
  }
}

const juntar = (partes: (string | null | 0)[]) => partes.filter(Boolean).join(" · ")
