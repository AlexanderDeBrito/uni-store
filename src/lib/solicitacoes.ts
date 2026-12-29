import type {
  AutorHistorico,
  Prisma,
  StatusSolicitacao,
  TipoEmail,
} from "@prisma/client"
import { enfileirarEmail } from "@/lib/email"
import { ErroDeNegocio } from "@/lib/erros"
import { exigirMudancaDeStatus } from "@/lib/solicitacao-status"

type Tx = Prisma.TransactionClient

/** Próximo protocolo. Vem de uma sequência: envios simultâneos não colidem. */
export async function gerarProtocolo(tx: Tx): Promise<string> {
  const [{ numero }] = await tx.$queryRaw<{ numero: bigint }[]>`
    SELECT nextval('"Solicitacao_codigo_seq"') AS numero
  `
  return `S-${String(numero).padStart(4, "0")}`
}

/** Trava a solicitação até o fim da transação: mudanças entram em fila. */
export async function travarSolicitacao(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Solicitacao" WHERE "id" = ${id} FOR UPDATE`
  const solicitacao = await tx.solicitacao.findUnique({
    where: { id },
    include: { evento: { select: { nome: true } } },
  })
  if (!solicitacao) throw new ErroDeNegocio("Solicitação não encontrada.")
  return solicitacao
}

const EMAIL_DO_STATUS: Partial<Record<StatusSolicitacao, TipoEmail>> = {
  APROVADA: "APROVADO",
  PRONTA: "PRONTO",
  ATENDIDA: "ENTREGUE",
  CANCELADA: "CANCELADO",
}

/**
 * Muda o estado de uma solicitação já travada: confere a passagem, grava o
 * marco e o histórico e põe o e-mail na fila. Tudo na transação de quem chama;
 * devolve o id do e-mail para enviar depois dela.
 */
export async function mudarStatus(
  tx: Tx,
  solicitacao: Awaited<ReturnType<typeof travarSolicitacao>>,
  para: StatusSolicitacao,
  dados: {
    usuarioId: string
    descricao: string
    campos?: Prisma.SolicitacaoUncheckedUpdateInput
  }
): Promise<string | null> {
  exigirMudancaDeStatus(solicitacao.status, para)
  const agora = new Date()
  const { usuarioId, descricao, campos } = dados
  const marcos: Partial<
    Record<StatusSolicitacao, Prisma.SolicitacaoUncheckedUpdateInput>
  > = {
    APROVADA: { aprovadoEm: agora, aprovadoPorId: usuarioId },
    PRONTA: { prontoEm: agora },
    ATENDIDA: { entregueEm: agora, entreguePorId: usuarioId },
    CANCELADA: { canceladoEm: agora },
  }
  await tx.solicitacao.update({
    where: { id: solicitacao.id },
    data: { ...campos, ...marcos[para], status: para },
  })
  await registrarHistorico(tx, solicitacao.id, {
    autor: "EQUIPE",
    usuarioId,
    descricao,
    statusDe: solicitacao.status,
    statusPara: para,
  })
  const tipo = EMAIL_DO_STATUS[para]
  return tipo ? enfileirarEmail(tx, solicitacao, tipo, agora) : null
}

export async function registrarHistorico(
  tx: Tx,
  solicitacaoId: string,
  dados: {
    autor: AutorHistorico
    descricao: string
    usuarioId?: string
    statusDe?: StatusSolicitacao
    statusPara?: StatusSolicitacao
  }
): Promise<void> {
  await tx.solicitacaoHistorico.create({ data: { solicitacaoId, ...dados } })
}
