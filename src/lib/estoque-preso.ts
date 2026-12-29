import type { Prisma } from "@prisma/client"
import { ErroDeNegocio } from "@/lib/erros"

type Tx = Prisma.TransactionClient

/**
 * Estoque preso (`estoqueReservado`).
 *
 * Prender é o que impede duas pessoas de levarem a mesma última peça. Só
 * validar o saldo antes de gravar não basta: duas requisições simultâneas — ou
 * dois pedidos feitos com minutos de diferença — leem "1 disponível" e ambas
 * passam. O estoque físico (`estoqueAtual`) não muda aqui; o que muda é o
 * disponível, que é `estoqueAtual - estoqueReservado`.
 *
 * Só a Reserva de evento prende. A solicitação do líder não: ela dimensiona a
 * produção e baixa o estoque na entrega.
 */

/** Rótulo do item para mensagens de erro: "Camiseta Bordô — M". */
export function descreverItem(
  variacao: { cor: string; tamanho: string; produto: { nome: string } } | null
): string {
  if (!variacao) return "produto"
  const detalhe = [variacao.cor, variacao.tamanho].filter(Boolean).join(" — ")
  return detalhe ? `${variacao.produto.nome} ${detalhe}` : variacao.produto.nome
}

/**
 * Prende peças. O UPDATE condicional é a trava: o banco só incrementa se ainda
 * couber no saldo, então duas transações concorrentes não passam as duas.
 */
export async function segurarEstoque(
  tx: Tx,
  variacaoId: string,
  quantidade: number
) {
  const afetados = await tx.$executeRaw`
    UPDATE "Variacao"
    SET "estoqueReservado" = "estoqueReservado" + ${quantidade}
    WHERE "id" = ${variacaoId}
      AND "estoqueAtual" - "estoqueReservado" >= ${quantidade}
  `
  if (afetados === 0) {
    const v = await tx.variacao.findUnique({
      where: { id: variacaoId },
      include: { produto: true },
    })
    const disponivel = v ? v.estoqueAtual - v.estoqueReservado : 0
    throw new ErroDeNegocio(
      `Estoque insuficiente de ${descreverItem(v)}. Disponível: ${disponivel}`
    )
  }
}

/** Devolve as peças presas ao disponível (cancelamento, entrega, expiração). */
export async function liberarEstoque(
  tx: Tx,
  variacaoId: string,
  quantidade: number
) {
  await tx.$executeRaw`
    UPDATE "Variacao"
    SET "estoqueReservado" = GREATEST("estoqueReservado" - ${quantidade}, 0)
    WHERE "id" = ${variacaoId}
  `
}

/**
 * Trava as variações sempre na mesma ordem: duas vendas com as mesmas peças em
 * ordem trocada esperariam uma pela outra para sempre.
 */
export async function travarVariacoes(tx: Tx, ids: string[]) {
  await tx.$queryRaw`
    SELECT "id" FROM "Variacao" WHERE "id" = ANY(${ids}) ORDER BY "id" FOR UPDATE
  `
}

/** Baixa do estoque. Venda e entrega só consomem o que não está preso em reservas. */
export async function baixarEstoque(tx: Tx, variacaoId: string, quantidade: number) {
  const baixa = await tx.$executeRaw`
    UPDATE "Variacao"
    SET "estoqueAtual" = "estoqueAtual" - ${quantidade}
    WHERE "id" = ${variacaoId}
      AND "estoqueAtual" - "estoqueReservado" >= ${quantidade}
  `
  if (baixa > 0) return

  const v = await tx.variacao.findUnique({
    where: { id: variacaoId },
    include: { produto: true },
  })
  const disponivel = v ? v.estoqueAtual - v.estoqueReservado : 0
  throw new ErroDeNegocio(
    `Estoque insuficiente de ${descreverItem(v)}. Disponível: ${disponivel}`
  )
}

/** Devolve ao disponível tudo que uma reserva em aberto prendia. */
export async function liberarItensDaReserva(tx: Tx, reservaId: string) {
  const itens = await tx.reservaItem.findMany({ where: { reservaId } })
  for (const item of itens) {
    await liberarEstoque(tx, item.variacaoId, item.quantidade)
  }
}
