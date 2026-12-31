import type { PapelUsuario } from "@prisma/client"

/** Fonte única de quem pode o quê. Páginas, actions e menu consultam daqui. */

/** O que o vendedor (OPERADOR) pode. */
const DO_OPERADOR = [
  "dashboard.ver",
  "vendas.ver",
  "vendas.criar",
  "produtos.ver",
  "estoque.ver",
  "eventos.ver",
  "reservas.ver",
  "reservas.operar", // confirmar retirada / marcar não retirada
  "solicitacoes.ver",
  "solicitacoes.entregar",
] as const

const SO_DO_ADMIN = [
  "lucro.ver", // todo custo e lucro
  "cpf.verCompleto",
  "vendas.editar",
  "vendas.excluir",
  "produtos.gerenciar",
  "estoque.movimentar", // entrada e ajuste
  "producao.ver",
  "producao.gerenciar",
  "eventos.gerenciar",
  "reservas.gerenciar", // editar / cancelar
  "solicitacoes.gerenciar", // aprovar, pronto, cancelar, e-mail, gerar pedido
  "organizacao.ver",
  "organizacao.gerenciar",
  "usuarios.gerenciar",
] as const

export const PERMISSOES = [...DO_OPERADOR, ...SO_DO_ADMIN] as const

export type Permissao = (typeof PERMISSOES)[number]

const POR_PAPEL: Record<PapelUsuario, ReadonlySet<Permissao>> = {
  ADMIN: new Set(PERMISSOES),
  OPERADOR: new Set(DO_OPERADOR),
}

export function pode(papel: PapelUsuario, permissao: Permissao): boolean {
  return POR_PAPEL[papel].has(permissao)
}
