import { db } from "@/lib/db"
import { labelFormaPagamento } from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import {
  LIMITE_PUBLICO_IP,
  chaveLimite,
  consumirTentativa,
  devolverTentativa,
  obterIp,
} from "@/lib/limite-tentativas"
import {
  INCLUIR_NO_RESUMO,
  resumirItens,
  type LinhaDoResumo,
  type PedidoParaResumo,
} from "@/lib/pedido-resumo"
import { STATUS_SOLICITACAO } from "@/lib/solicitacao-status"

/** O pedido como o próprio líder vê, na página dele e pelo link do e-mail. */
export type PedidoVisto = {
  codigo: string
  status: keyof typeof STATUS_SOLICITACAO
  rotulo: string
  campanha: string
  congregacao: string
  formaPagamento: string | null
  motivoCancelamento: string | null
  /** O que já aconteceu, em ordem. */
  marcos: { rotulo: string; quando: string }[]
  linhas: LinhaDoResumo[]
  totalPecas: number
  /** Centavos. Depois da entrega com venda, é o que foi pago. */
  total: number | null
  pago: boolean
}

/** Sem nome de pessoa, telefone, e-mail nem id: só o que o link pode mostrar. */
export function verPedido(p: PedidoParaResumo): PedidoVisto {
  const marcos: [string, Date | null][] = [
    ["Recebido", p.criadoEm],
    ["Aprovado", p.aprovadoEm],
    ["Pronto para retirada", p.prontoEm],
    ["Entregue", p.entregueEm],
    ["Cancelado", p.canceladoEm],
  ]
  const resumo = resumirItens(p.itens)
  return {
    codigo: p.codigo,
    status: p.status,
    rotulo: STATUS_SOLICITACAO[p.status],
    campanha: p.evento.nome,
    congregacao: `${p.congregacao.nome} (${p.congregacao.setor.nome})`,
    formaPagamento: p.formaPagamento && labelFormaPagamento(p.formaPagamento),
    motivoCancelamento: p.motivoCancelamento,
    marcos: marcos.flatMap(([rotulo, data]) =>
      data ? [{ rotulo, quando: formatarDataHora(data) }] : []
    ),
    ...resumo,
    total: p.venda ? p.venda.total : resumo.total,
    pago: p.venda !== null,
  }
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/

/**
 * Pedido de um token de acompanhamento. Token malformado e inexistente dão a
 * mesma resposta, e os dois contam no limite do IP; o certo não conta.
 */
export async function acompanharPedido(
  token: string,
  cabecalhos: Headers
): Promise<PedidoVisto | "MUITAS_TENTATIVAS" | null> {
  const chave = chaveLimite("acompanhamento", obterIp(cabecalhos))
  if (!(await consumirTentativa(chave, LIMITE_PUBLICO_IP))) {
    return "MUITAS_TENTATIVAS"
  }
  const pedido = TOKEN.test(token)
    ? await db.solicitacao.findUnique({
        where: { tokenAcompanhamento: token },
        include: INCLUIR_NO_RESUMO,
      })
    : null
  if (!pedido) return null
  await devolverTentativa(chave, LIMITE_PUBLICO_IP)
  return verPedido(pedido)
}
