import type { FormaPagamento, StatusSolicitacao } from "@prisma/client"
import type { SituacaoDaCampanha } from "@/lib/campanha"
import { labelFormaPagamento } from "@/lib/constantes"
import { STATUS_SOLICITACAO } from "@/lib/solicitacao-status"

/** Regras do pedido feito pelo link, sem banco: valem na tela e no servidor. */

export const MAXIMO_DE_LINHAS = 300
export const MAXIMO_POR_LINHA = 999
export const MAXIMO_DE_ALTERACOES = 20

/** Por que o líder não pode mais alterar o próprio pedido; null = pode. */
export function motivoDaTrava(
  pedido: { status: StatusSolicitacao; alteracoesLider: number },
  campanha: SituacaoDaCampanha
): string | null {
  if (pedido.status === "CANCELADA") {
    return "Este pedido foi cancelado e não pode mais ser alterado. Fale com a equipe."
  }
  if (pedido.status === "ATENDIDA") return "Este pedido já foi entregue."
  if (pedido.status !== "ABERTA") {
    return `Este pedido está como "${STATUS_SOLICITACAO[pedido.status]}" e não pode mais ser alterado pelo link. Se precisar mudar algo, fale com a equipe.`
  }
  if (!campanha.aberta) return `${campanha.texto} O pedido não pode mais ser alterado.`
  if (pedido.alteracoesLider >= MAXIMO_DE_ALTERACOES) {
    return `Este pedido já foi alterado ${MAXIMO_DE_ALTERACOES} vezes, que é o limite. Se precisar mudar algo, fale com a equipe.`
  }
  return null
}

export type ConteudoDoPedido = {
  congregacaoId: string
  congregacao: string
  liderNome: string
  liderTelefone: string | null
  formaPagamento: FormaPagamento | null
  observacoes: string | null
  itens: {
    pessoaNome: string
    variacaoId: string
    quantidade: number
    precoUnitario: number | null
  }[]
}

function somar(itens: ConteudoDoPedido["itens"]): Map<string, number> {
  const soma = new Map<string, number>()
  for (const i of itens) {
    soma.set(i.variacaoId, (soma.get(i.variacaoId) ?? 0) + i.quantidade)
  }
  return soma
}

const listar = (itens: ConteudoDoPedido["itens"], comPreco: boolean) =>
  itens
    .map((i) =>
      JSON.stringify([
        i.pessoaNome,
        i.variacaoId,
        i.quantidade,
        comPreco ? i.precoUnitario : null,
      ])
    )
    .sort()
    .join()

/** O que mudou, com o antes e o depois. Vazio = o conteúdo é o mesmo. */
export function descreverAlteracoes(
  antes: ConteudoDoPedido,
  depois: ConteudoDoPedido,
  nomeDaPeca: (variacaoId: string) => string
): string[] {
  const mudancas: string[] = []
  function campo(rotulo: string, de: string | null, para: string | null) {
    if (de !== para) mudancas.push(`${rotulo}: ${de ?? "—"} → ${para ?? "—"}`)
  }
  if (antes.congregacaoId !== depois.congregacaoId) {
    mudancas.push(`Congregação: ${antes.congregacao} → ${depois.congregacao}`)
  }
  campo("Nome", antes.liderNome, depois.liderNome)
  campo("Telefone", antes.liderTelefone, depois.liderTelefone)
  campo(
    "Pagamento",
    antes.formaPagamento && labelFormaPagamento(antes.formaPagamento),
    depois.formaPagamento && labelFormaPagamento(depois.formaPagamento)
  )
  campo("Observações", antes.observacoes, depois.observacoes)

  const de = somar(antes.itens)
  const para = somar(depois.itens)
  for (const id of new Set([...de.keys(), ...para.keys()])) {
    const [a, b] = [de.get(id) ?? 0, para.get(id) ?? 0]
    if (a !== b) mudancas.push(`${nomeDaPeca(id)}: ${a} → ${b}`)
  }
  const mesmasPecas = [...de].every(([id, n]) => para.get(id) === n)
  if (
    mesmasPecas &&
    de.size === para.size &&
    listar(antes.itens, false) !== listar(depois.itens, false)
  ) {
    mudancas.push("Nomes ou divisão das peças entre as pessoas")
  } else if (
    listar(antes.itens, false) === listar(depois.itens, false) &&
    listar(antes.itens, true) !== listar(depois.itens, true)
  ) {
    mudancas.push("Preços atualizados para os de hoje")
  }
  return mudancas
}
