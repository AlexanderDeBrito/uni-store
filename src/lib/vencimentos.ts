import { inicioDeHoje } from "@/lib/data"
import { db } from "@/lib/db"
import { encerrarReserva, validadeDaReserva } from "@/lib/reservas"

/**
 * Encerra as reservas que passaram da validade e devolve as peças. Não há
 * agendador: roda antes de cada tela ou ação que depende do estoque livre ou das
 * reservas. Solicitação de líder não prende estoque: não vence sozinha.
 *
 * Fora de `src/server` de propósito: lá, com "use server", viraria endpoint
 * público. Não chama `revalidatePath`, que o Next proíbe durante a renderização
 * (e as telas de estoque já são dinâmicas).
 */
export async function liberarReservasVencidas(): Promise<number> {
  const agora = new Date()
  const hoje = inicioDeHoje()
  const candidatas = await db.reserva.findMany({
    where: {
      status: "RESERVADA",
      OR: [
        { expiraEm: { lte: agora } },
        // O que acontece hoje ainda não venceu.
        { evento: { dataFim: { lt: hoje } } },
        { evento: { dataFim: null, dataInicio: { lt: hoje } } },
      ],
    },
    select: {
      id: true,
      expiraEm: true,
      evento: { select: { dataInicio: true, dataFim: true } },
    },
  })

  let encerradas = 0
  for (const { id, expiraEm, evento } of candidatas) {
    const { ate, depois } = validadeDaReserva({ expiraEm }, evento)
    if (ate > agora) continue
    // Uma transação por reserva: a trava dura pouco e uma falha não segura as outras.
    if (await db.$transaction((tx) => encerrarReserva(tx, id, depois))) encerradas++
  }
  return encerradas
}
