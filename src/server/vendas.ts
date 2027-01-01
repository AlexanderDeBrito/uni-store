"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import type { FormaPagamento, Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { limparCpf, validarCpf } from "@/lib/cpf"
import { ErroDeNegocio } from "@/lib/erros"
import {
  baixarEstoque,
  descreverItem,
  travarVariacoes,
} from "@/lib/estoque-preso"
import { formatarBRL } from "@/lib/money"
import { precoNaCorrecao, precoNaForma, soEmDinheiro } from "@/lib/preco"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { custoUnitarioVariacao } from "./custo"

type Tx = Prisma.TransactionClient

const formaSchema = z.enum(["CARTAO", "PIX", "DINHEIRO"], {
  message: "Selecione a forma de pagamento",
})

// Só nome do cliente, produto e forma de pagamento são obrigatórios. Preço não
// entra: quem manda é o do banco.
const vendaSchema = z.object({
  /** Gerada ao abrir o formulário: o mesmo envio repetido vira uma venda só. */
  chaveIdempotencia: z.uuid().optional(),
  nome: z.string().trim().min(1, "Informe o nome do cliente"),
  cpf: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || validarCpf(v), "CPF inválido"),
  congregacaoId: z.string().optional(),
  liderNome: z.string().trim().optional(),
  eventoId: z.string().optional(),
  formaPagamento: formaSchema,
  /** Quanto entrou em cada forma. Sem isto, o total vai todo na forma acima. */
  pagamentos: z
    .array(
      z.object({
        forma: formaSchema,
        valor: z.number().int().positive("Valor de pagamento inválido"),
      })
    )
    .min(1, "Informe ao menos uma forma de pagamento")
    .optional(),
  observacoes: z.string().trim().optional(),
  itens: z
    .array(
      z.object({
        /** Item já gravado, na edição: é o que preserva o preço da época. */
        id: z.string().optional(),
        variacaoId: z.string().min(1, "Selecione o produto"),
        quantidade: z
          .number({ message: "Informe a quantidade" })
          .int("Quantidade deve ser um número inteiro")
          .positive("Quantidade deve ser maior que zero"),
      })
    )
    .min(1, "Adicione pelo menos um produto"),
})

export type VendaPayload = z.infer<typeof vendaSchema>

export type VendaResult = {
  ok: boolean
  message?: string
  vendaId?: string
  /** Este envio já tinha virado venda antes; nada foi gravado agora. */
  repetida?: boolean
}

type ItemPrecificado = {
  variacaoId: string
  quantidade: number
  precoUnitario: number
  custoUnitario: number | null
}

/** Total e lucro da venda (lucro null se algum item não tem custo conhecido). */
function somarItens(itens: ItemPrecificado[]) {
  let total = 0
  let lucroTotal: number | null = 0
  for (const i of itens) {
    total += i.precoUnitario * i.quantidade
    if (i.custoUnitario === null) lucroTotal = null
    else if (lucroTotal !== null) {
      lucroTotal += (i.precoUnitario - i.custoUnitario) * i.quantidade
    }
  }
  return { total, lucroTotal }
}

/** Trava a venda até o fim da transação: edições e exclusão entram em fila. */
async function travarVenda(tx: Tx, vendaId: string) {
  const linhas = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Venda" WHERE "id" = ${vendaId} FOR UPDATE
  `
  if (linhas.length === 0) throw new ErroDeNegocio("Venda não encontrada.")
}

/** Item novo: preço (da forma de pagamento) e custo de agora, só de produto à venda. */
async function precificar(
  tx: Tx,
  item: { variacaoId: string; quantidade: number },
  emDinheiro: boolean
): Promise<ItemPrecificado> {
  const variacao = await tx.variacao.findUnique({
    where: { id: item.variacaoId },
    include: { produto: true },
  })
  if (!variacao) throw new ErroDeNegocio("Produto não encontrado.")
  if (!variacao.produto.ativo) {
    throw new ErroDeNegocio(`${descreverItem(variacao)} não está mais à venda.`)
  }
  return {
    variacaoId: item.variacaoId,
    quantidade: item.quantidade,
    precoUnitario: precoNaForma(variacao.produto, emDinheiro),
    custoUnitario: await custoUnitarioVariacao(tx, item.variacaoId),
  }
}

/** Quantidade total por variação. */
function porVariacao(itens: { variacaoId: string; quantidade: number }[]) {
  const mapa = new Map<string, number>()
  for (const i of itens) {
    mapa.set(i.variacaoId, (mapa.get(i.variacaoId) ?? 0) + i.quantidade)
  }
  return mapa
}

type Pagamento = { forma: FormaPagamento; valor: number }

/**
 * Divisão do pagamento, ou null quando o total vai todo na forma escolhida. Sem
 * a lista no envio, uma venda dividida mantém a divisão que tem.
 */
function divisaoDoPagamento(
  dados: VendaPayload,
  gravados: Pagamento[] = []
): Pagamento[] | null {
  if (dados.pagamentos) return dados.pagamentos
  if (gravados.length < 2) return null
  return gravados.map(({ forma, valor }) => ({ forma, valor }))
}

/** Pagamentos a gravar, já conferidos com o total. */
function fecharPagamentos(
  dados: VendaPayload,
  total: number,
  divisao: Pagamento[] | null
) {
  const pagamentos = divisao ?? [{ forma: dados.formaPagamento, valor: total }]

  const soma = pagamentos.reduce((acc, p) => acc + p.valor, 0)
  if (soma !== total) {
    throw new ErroDeNegocio(
      `A soma dos pagamentos (${formatarBRL(soma)}) não fecha com o total da venda (${formatarBRL(total)}).`
    )
  }
  // A forma predominante fica na venda, para a lista e o filtro.
  const predominante = pagamentos.reduce((a, b) => (b.valor > a.valor ? b : a))
  return { pagamentos, formaPagamento: predominante.forma }
}

/** Só mantém cadastro de cliente quando há CPF (chave do cliente recorrente). */
async function resolverCliente(tx: Tx, dados: VendaPayload) {
  const cpf = dados.cpf ? limparCpf(dados.cpf) : ""
  if (!cpf) return null

  return tx.cliente.upsert({
    where: { cpf },
    update: {
      nome: dados.nome,
      ...(dados.congregacaoId && { congregacaoId: dados.congregacaoId }),
    },
    create: {
      cpf,
      nome: dados.nome,
      congregacaoId: dados.congregacaoId || null,
    },
  })
}

function revalidarVendas() {
  revalidatePath("/vendas")
  revalidatePath("/estoque")
  revalidatePath("/dashboard")
}

/** Inesperado vira mensagem genérica; o log não leva dados do comprador. */
function falha(e: unknown, acao: string): VendaResult {
  if (e instanceof ErroDeNegocio) return { ok: false, message: e.message }
  const { name, code } = e as { name?: string; code?: string }
  console.error(`[${acao}]`, name, code)
  return {
    ok: false,
    message: "Não foi possível concluir. Nada foi gravado; tente novamente.",
  }
}

/** Venda que este mesmo envio já criou, se houver. */
async function vendaDoEnvio(chave: string | undefined): Promise<VendaResult | null> {
  if (!chave) return null
  const venda = await db.venda.findUnique({
    where: { chaveIdempotencia: chave },
    select: { id: true },
  })
  return (
    venda && {
      ok: true,
      repetida: true,
      vendaId: venda.id,
      message: "Esta venda já estava registrada; nada foi duplicado.",
    }
  )
}

export async function criarVenda(payload: VendaPayload): Promise<VendaResult> {
  const acesso = await exigirNaAction("vendas.criar")
  if (!acesso.ok) return acesso

  const parsed = vendaSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data
  const usuarioId = acesso.usuario.id
  const divisao = divisaoDoPagamento(dados)
  const emDinheiro = soEmDinheiro(divisao ?? [{ forma: dados.formaPagamento }])

  const anterior = await vendaDoEnvio(dados.chaveIdempotencia)
  if (anterior) return anterior

  try {
    await liberarReservasVencidas()
    const vendaId = await db.$transaction(async (tx) => {
      // Primeira escrita de propósito: com a mesma chave, o segundo envio
      // espera aqui pelo primeiro e cai na unicidade sem ter tocado em nada.
      const venda = await tx.venda.create({
        data: {
          chaveIdempotencia: dados.chaveIdempotencia,
          clienteNome: dados.nome,
          congregacaoId: dados.congregacaoId || null,
          liderNome: dados.liderNome || null,
          eventoId: dados.eventoId || null,
          formaPagamento: dados.formaPagamento,
          observacoes: dados.observacoes || null,
          total: 0,
          usuarioId,
        },
      })
      const cliente = await resolverCliente(tx, dados)

      await travarVariacoes(tx, dados.itens.map((i) => i.variacaoId))
      const itens: ItemPrecificado[] = []
      for (const item of dados.itens) {
        const precificado = await precificar(tx, item, emDinheiro)
        await baixarEstoque(tx, item.variacaoId, item.quantidade)
        await tx.vendaItem.create({
          data: { vendaId: venda.id, ...precificado },
        })
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId: item.variacaoId,
            tipo: "SAIDA",
            origem: "VENDA",
            quantidade: item.quantidade,
            vendaId: venda.id,
            usuarioId,
          },
        })
        itens.push(precificado)
      }

      const { total, lucroTotal } = somarItens(itens)
      const { pagamentos, formaPagamento } = fecharPagamentos(
        dados,
        total,
        divisao
      )
      await tx.vendaPagamento.createMany({
        data: pagamentos.map((p) => ({ vendaId: venda.id, ...p })),
      })
      await tx.venda.update({
        where: { id: venda.id },
        data: {
          clienteId: cliente?.id ?? null,
          formaPagamento,
          total,
          lucroTotal,
        },
      })
      return venda.id
    })

    revalidarVendas()
    return { ok: true, message: "Venda registrada.", vendaId }
  } catch (e) {
    // Dois envios ao mesmo tempo: o outro gravou primeiro, e a venda é dele.
    return (
      (await vendaDoEnvio(dados.chaveIdempotencia)) ?? falha(e, "criarVenda")
    )
  }
}

/**
 * Corrige os dados de uma venda. Item já gravado mantém preço e custo da época,
 * inclusive se a quantidade mudar; trocar entre dinheiro e cartão/Pix troca o
 * preço só de quem ainda está no preço atual (ver precoNaCorrecao). Item novo (ou com a variação trocada) entra
 * pelo preço atual. O estoque anda só pela diferença.
 */
export async function editarVenda(
  vendaId: string,
  payload: VendaPayload
): Promise<VendaResult> {
  const acesso = await exigirNaAction("vendas.editar")
  if (!acesso.ok) return acesso

  const parsed = vendaSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data
  const usuarioId = acesso.usuario.id

  try {
    await liberarReservasVencidas()
    await db.$transaction(async (tx) => {
      await travarVenda(tx, vendaId)
      const gravados = await tx.vendaItem.findMany({
        where: { vendaId },
        include: { variacao: { include: { produto: true } } },
      })
      const pagamentosGravados = await tx.vendaPagamento.findMany({
        where: { vendaId },
      })
      const divisao = divisaoDoPagamento(dados, pagamentosGravados)
      const eraEmDinheiro = soEmDinheiro(pagamentosGravados)
      const emDinheiro = soEmDinheiro(
        divisao ?? [{ forma: dados.formaPagamento }]
      )

      const idsEnviados = dados.itens.flatMap((i) => i.id ?? [])
      if (
        new Set(idsEnviados).size !== idsEnviados.length ||
        idsEnviados.some((id) => !gravados.some((g) => g.id === id))
      ) {
        throw new ErroDeNegocio(
          "Esta venda mudou depois que você a abriu. Recarregue a página e refaça a correção."
        )
      }

      await travarVariacoes(
        tx,
        [...gravados, ...dados.itens].map((i) => i.variacaoId)
      )

      const itens: ItemPrecificado[] = []
      const mantidos: string[] = []
      for (const item of dados.itens) {
        const gravado = gravados.find(
          (g) => g.id === item.id && g.variacaoId === item.variacaoId
        )
        if (gravado) {
          const { variacaoId, custoUnitario } = gravado
          const { quantidade } = item
          const precoUnitario = precoNaCorrecao(
            gravado.precoUnitario,
            gravado.variacao.produto,
            eraEmDinheiro,
            emDinheiro
          )
          mantidos.push(gravado.id)
          if (
            quantidade !== gravado.quantidade ||
            precoUnitario !== gravado.precoUnitario
          ) {
            await tx.vendaItem.update({
              where: { id: gravado.id },
              data: { quantidade, precoUnitario },
            })
          }
          itens.push({ variacaoId, quantidade, precoUnitario, custoUnitario })
        } else {
          const precificado = await precificar(tx, item, emDinheiro)
          const novo = await tx.vendaItem.create({
            data: { vendaId, ...precificado },
          })
          mantidos.push(novo.id)
          itens.push(precificado)
        }
      }
      await tx.vendaItem.deleteMany({
        where: { vendaId, id: { notIn: mantidos } },
      })

      const antes = porVariacao(gravados)
      const depois = porVariacao(itens)
      for (const variacaoId of new Set([...antes.keys(), ...depois.keys()])) {
        const diferenca =
          (depois.get(variacaoId) ?? 0) - (antes.get(variacaoId) ?? 0)
        if (diferenca === 0) continue
        if (diferenca > 0) await baixarEstoque(tx, variacaoId, diferenca)
        else {
          await tx.variacao.update({
            where: { id: variacaoId },
            data: { estoqueAtual: { increment: -diferenca } },
          })
        }
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId,
            tipo: diferenca > 0 ? "SAIDA" : "ENTRADA",
            origem: "EDICAO_VENDA",
            quantidade: Math.abs(diferenca),
            vendaId,
            observacao:
              diferenca > 0
                ? "Saída por edição da venda"
                : "Devolução por edição da venda",
            usuarioId,
          },
        })
      }

      const { total, lucroTotal } = somarItens(itens)
      const { pagamentos, formaPagamento } = fecharPagamentos(
        dados,
        total,
        divisao
      )
      const resumo = (lista: { forma: string; valor: number }[]) =>
        lista.map((p) => `${p.forma}:${p.valor}`).sort().join()
      if (resumo(pagamentos) !== resumo(pagamentosGravados)) {
        await tx.vendaPagamento.deleteMany({ where: { vendaId } })
        await tx.vendaPagamento.createMany({
          data: pagamentos.map((p) => ({ vendaId, ...p })),
        })
      }

      const cliente = await resolverCliente(tx, dados)
      await tx.venda.update({
        where: { id: vendaId },
        data: {
          clienteId: cliente?.id ?? null,
          clienteNome: dados.nome,
          congregacaoId: dados.congregacaoId || null,
          liderNome: dados.liderNome || null,
          eventoId: dados.eventoId || null,
          formaPagamento,
          observacoes: dados.observacoes || null,
          total,
          lucroTotal,
        },
      })
    })

    revalidarVendas()
    return { ok: true, message: "Venda atualizada.", vendaId }
  } catch (e) {
    return falha(e, "editarVenda")
  }
}

export async function excluirVenda(vendaId: string): Promise<VendaResult> {
  const acesso = await exigirNaAction("vendas.excluir")
  if (!acesso.ok) return acesso

  try {
    await db.$transaction(async (tx) => {
      await travarVenda(tx, vendaId)
      const itens = await tx.vendaItem.findMany({ where: { vendaId } })
      await travarVariacoes(tx, itens.map((i) => i.variacaoId))

      for (const { variacaoId, quantidade } of itens) {
        await tx.variacao.update({
          where: { id: variacaoId },
          data: { estoqueAtual: { increment: quantidade } },
        })
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId,
            tipo: "ENTRADA",
            origem: "EXCLUSAO_VENDA",
            quantidade,
            observacao: `Devolução por exclusão da venda ${vendaId}`,
            usuarioId: acesso.usuario.id,
          },
        })
      }
      await tx.venda.delete({ where: { id: vendaId } })
    })

    revalidarVendas()
    return { ok: true, message: "Venda excluída e estoque devolvido." }
  } catch (e) {
    return falha(e, "excluirVenda")
  }
}
