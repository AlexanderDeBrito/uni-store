import { db } from "@/lib/db"
import { liberarItensDaReserva } from "@/lib/estoque-preso"

/**
 * Encerramento automático das reservas de eventos passados. Roda ao abrir a
 * lista de reservas. Solicitação de líder não prende estoque: não vence sozinha.
 *
 * Fora de `src/server` de propósito: lá, com "use server", viraria endpoint
 * público. Não chama `revalidatePath`, que o Next proíbe durante a renderização
 * (e as telas de estoque já são dinâmicas).
 */

/** Evento já passou. O que acontece hoje ainda não venceu. */
function eventoPassado() {
  const inicioDeHoje = new Date()
  inicioDeHoje.setHours(0, 0, 0, 0)
  return {
    OR: [
      { dataFim: { lt: inicioDeHoje } },
      { dataFim: null, dataInicio: { lt: inicioDeHoje } },
    ],
  }
}

/** Reservas não retiradas viram inadimplentes e devolvem as peças. */
export async function liberarReservasVencidas(): Promise<number> {
  const vencidas = await db.reserva.findMany({
    where: { status: "RESERVADA", evento: eventoPassado() },
    select: { id: true },
  })
  if (vencidas.length === 0) return 0

  await db.$transaction(async (tx) => {
    for (const r of vencidas) {
      await liberarItensDaReserva(tx, r.id)
      await tx.reserva.update({
        where: { id: r.id },
        data: { status: "INADIMPLENTE" },
      })
    }
  })
  return vencidas.length
}
