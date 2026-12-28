import { db } from "@/lib/db"
import { liberarEstoque, liberarItensDaReserva } from "@/lib/estoque-preso"

/**
 * Encerramento automático do que ficou de eventos passados. Roda ao abrir as
 * listas de reservas e de solicitações.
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

/**
 * Solta o estoque preso por solicitações abertas de eventos que já passaram.
 *
 * Sem isto um líder que pede e some deixaria a peça presa para sempre: ninguém
 * mais consegue solicitá-la e ela também nunca é entregue.
 *
 * `EM_PRODUCAO` fica de fora de propósito — já existe peça encomendada por
 * causa dela, e cancelar sozinho descasaria a solicitação do pedido.
 */
export async function liberarSolicitacoesVencidas(): Promise<number> {
  const vencidas = await db.solicitacao.findMany({
    where: { status: "ABERTA", evento: eventoPassado() },
    include: { itens: true },
  })
  if (vencidas.length === 0) return 0

  await db.$transaction(async (tx) => {
    for (const s of vencidas) {
      for (const item of s.itens) {
        await liberarEstoque(tx, item.variacaoId, item.quantidade)
      }
      await tx.solicitacao.update({
        where: { id: s.id },
        data: { status: "CANCELADA" },
      })
    }
  })
  return vencidas.length
}
