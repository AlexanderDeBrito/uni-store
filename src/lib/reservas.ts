import type { Evento, Prisma, Reserva } from "@prisma/client"
import { STATUS_RESERVA } from "@/lib/constantes"
import { formatarDataHora, horaDeBrasilia } from "@/lib/data"
import { ErroDeNegocio } from "@/lib/erros"
import { liberarEstoque, travarVariacoes } from "@/lib/estoque-preso"

/** Regras da reserva de evento: quando o link abre e até quando ela segura a peça. */

type Tx = Prisma.TransactionClient
type DatasDoEvento = Pick<Evento, "dataInicio" | "dataFim">

/**
 * Último instante do evento em Brasília. As datas do evento são dias, gravados à
 * meia-noite do servidor: o dia se lê no fuso dele.
 */
export function fimDoEvento({ dataInicio, dataFim }: DatasDoEvento): Date {
  const dia = (dataFim ?? dataInicio).toLocaleDateString("sv-SE")
  return horaDeBrasilia(dia, "23:59:59.999") as Date
}

export type SituacaoDaReserva =
  | { aberta: true }
  | {
      aberta: false
      motivo: "NAO_PUBLICADA" | "NAO_ABRIU" | "ENCERRADA"
      titulo: string
      texto: string
    }

/** Mesma resposta para link inexistente e link não publicado. */
export const RESERVA_INDISPONIVEL = {
  aberta: false,
  motivo: "NAO_PUBLICADA",
  titulo: "Link indisponível",
  texto:
    "Este link não está recebendo reservas. Confira o endereço com quem enviou.",
} as const satisfies SituacaoDaReserva

export function situacaoDaReserva(
  evento:
    | (DatasDoEvento &
        Pick<Evento, "status" | "reservaPublicada" | "prazoReserva">)
    | null,
  agora = new Date()
): SituacaoDaReserva {
  if (!evento?.reservaPublicada) return RESERVA_INDISPONIVEL

  const encerrada = (texto: string) =>
    ({
      aberta: false,
      motivo: "ENCERRADA",
      titulo: "Reservas encerradas",
      texto,
    }) as const
  if (evento.status === "ENCERRADO" || fimDoEvento(evento) <= agora) {
    return encerrada("Este evento já foi encerrado.")
  }
  if (evento.prazoReserva && evento.prazoReserva <= agora) {
    return encerrada(
      `O prazo para reservas terminou em ${formatarDataHora(evento.prazoReserva)}.`
    )
  }
  if (evento.status === "PLANEJADO") {
    return {
      aberta: false,
      motivo: "NAO_ABRIU",
      titulo: "Reservas ainda não abertas",
      texto: "As reservas deste evento ainda não abriram. Tente novamente em breve.",
    }
  }
  return { aberta: true }
}

/**
 * Até quando a reserva segura as peças e no que ela vira depois. O que vier
 * antes: o prazo dela ou o fim do evento.
 */
export function validadeDaReserva(
  reserva: Pick<Reserva, "expiraEm">,
  evento: DatasDoEvento
): { ate: Date; depois: "EXPIRADA" | "INADIMPLENTE" } {
  const fim = fimDoEvento(evento)
  return reserva.expiraEm && reserva.expiraEm <= fim
    ? { ate: reserva.expiraEm, depois: "EXPIRADA" }
    : { ate: fim, depois: "INADIMPLENTE" }
}

/**
 * Telefone só com DDD e número, para a mesma pessoa contar uma vez só, com ou
 * sem parênteses, zero ou +55. Vazio quando não parece um telefone brasileiro.
 */
export function normalizarTelefone(telefone: string): string {
  let digitos = telefone.replace(/\D/g, "")
  if (digitos.length >= 12 && digitos.startsWith("55")) digitos = digitos.slice(2)
  if (digitos.startsWith("0")) digitos = digitos.slice(1)
  return digitos.length === 10 || digitos.length === 11 ? digitos : ""
}

/** Próximo código. Vem de uma sequência: envios simultâneos não colidem. */
export async function gerarCodigoReserva(tx: Tx): Promise<string> {
  const [{ numero }] = await tx.$queryRaw<{ numero: bigint }[]>`
    SELECT nextval('"Reserva_codigo_seq"') AS numero
  `
  return `R-${String(numero).padStart(4, "0")}`
}

/** Trava a reserva até o fim da transação e recusa a que não está em aberto. */
export async function travarReservaAberta(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Reserva" WHERE "id" = ${id} FOR UPDATE`
  const reserva = await tx.reserva.findUnique({
    where: { id },
    include: {
      evento: { select: { dataInicio: true, dataFim: true } },
      itens: { include: { variacao: { include: { produto: true } } } },
    },
  })
  if (!reserva) throw new ErroDeNegocio("Reserva não encontrada.")
  if (reserva.status !== "RESERVADA") {
    throw new ErroDeNegocio(
      `Esta reserva está como "${STATUS_RESERVA[reserva.status]}" e não pode mais mudar.`
    )
  }
  const { ate } = validadeDaReserva(reserva, reserva.evento)
  if (ate <= new Date()) {
    throw new ErroDeNegocio(`Esta reserva venceu em ${formatarDataHora(ate)}.`)
  }
  return reserva
}

/**
 * Encerra a reserva sem venda e devolve as peças. A passagem de RESERVADA é
 * condicional: de duas chamadas simultâneas, só uma devolve; a outra recebe false.
 */
export async function encerrarReserva(
  tx: Tx,
  id: string,
  status: "CANCELADA" | "INADIMPLENTE" | "EXPIRADA"
): Promise<boolean> {
  const { count } = await tx.reserva.updateMany({
    where: { id, status: "RESERVADA" },
    data: { status, encerradaEm: new Date() },
  })
  if (count === 0) return false

  const itens = await tx.reservaItem.findMany({ where: { reservaId: id } })
  await travarVariacoes(tx, itens.map((i) => i.variacaoId))
  for (const item of itens) {
    await liberarEstoque(tx, item.variacaoId, item.quantidade)
  }
  return true
}
