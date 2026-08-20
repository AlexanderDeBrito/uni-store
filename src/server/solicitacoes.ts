"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import type { StatusSolicitacao } from "@prisma/client"
import { db } from "@/lib/db"
import { requireAuth } from "@/lib/auth"
import { parseBRL } from "@/lib/money"
import { parseDataLocal } from "@/lib/data"
import { consolidarParaProducao } from "@/lib/producao"
import { liberarEstoque, segurarEstoque } from "@/lib/estoque-preso"
import type { ActionState } from "./action-state"

/**
 * Solicitação nominal da congregação.
 *
 * Diferente da Reserva: aqui NÃO se mexe em `estoqueReservado`. Numa conferência
 * o líder pede antes de a peça existir — o propósito é justamente descobrir
 * quanto produzir. Prender estoque inexistente só geraria erro de saldo.
 */

const pessoaSchema = z.object({
  pessoaNome: z.string().trim().min(1, "Informe o nome de cada pessoa"),
  variacaoId: z.string().min(1, "Escolha a peça de cada pessoa"),
  quantidade: z.number().int().positive().max(99),
})

const solicitacaoSchema = z.object({
  eventoId: z.string().min(1),
  congregacaoId: z.string().min(1, "Escolha a congregação"),
  liderNome: z.string().trim().min(1, "Informe seu nome"),
  liderTelefone: z.string().trim().min(8, "Informe um telefone válido"),
  observacoes: z.string().trim().optional(),
  itens: z.array(pessoaSchema).min(1, "Adicione pelo menos uma pessoa"),
})

export type SolicitacaoPayload = z.infer<typeof solicitacaoSchema>
export type SolicitacaoResult = ActionState & { codigo?: string }

/** Envio pelo link público do líder — sem login. */
export async function criarSolicitacao(
  payload: SolicitacaoPayload
): Promise<SolicitacaoResult> {
  const parsed = solicitacaoSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data

  const evento = await db.evento.findUnique({
    where: { id: dados.eventoId },
    include: { produtos: { select: { variacaoId: true } } },
  })
  if (!evento || evento.status === "ENCERRADO") {
    return { ok: false, message: "Este evento não está mais recebendo solicitações." }
  }
  if (evento.prazoReserva && evento.prazoReserva < new Date()) {
    return { ok: false, message: "O prazo para solicitações deste evento encerrou." }
  }

  // Só valem as peças que o evento liberou; impede um id forjado de entrar.
  const liberadas = new Set(evento.produtos.map((p) => p.variacaoId))
  if (dados.itens.some((i) => !liberadas.has(i.variacaoId))) {
    return { ok: false, message: "Há uma peça que não pertence a este evento." }
  }

  const congregacao = await db.congregacao.findUnique({
    where: { id: dados.congregacaoId },
  })
  if (!congregacao || !congregacao.ativo) {
    return { ok: false, message: "Congregação não encontrada." }
  }

  // Não se pede mais do que existe. A soma é por variação, e não por linha:
  // duas pessoas pedindo o mesmo tamanho contam juntas contra o saldo.
  const pedidoPorVariacao = new Map<string, number>()
  for (const i of dados.itens) {
    pedidoPorVariacao.set(
      i.variacaoId,
      (pedidoPorVariacao.get(i.variacaoId) ?? 0) + i.quantidade
    )
  }
  const variacoes = await db.variacao.findMany({
    where: { id: { in: [...pedidoPorVariacao.keys()] } },
    include: { produto: { select: { nome: true } } },
  })
  for (const v of variacoes) {
    const disponivel = v.estoqueAtual - v.estoqueReservado
    const pedido = pedidoPorVariacao.get(v.id) ?? 0
    if (pedido > disponivel) {
      const detalhe = [v.cor, v.tamanho].filter(Boolean).join(" — ")
      const nome = detalhe ? `${v.produto.nome} ${detalhe}` : v.produto.nome
      return {
        ok: false,
        message: `Só há ${disponivel} disponível(is) de ${nome}, e a solicitação pede ${pedido}.`,
      }
    }
  }

  try {
    const codigo = await db.$transaction(async (tx) => {
      const total = await tx.solicitacao.count()
      const codigo = `S-${String(total + 1).padStart(4, "0")}`

      const solicitacao = await tx.solicitacao.create({
        data: {
          codigo,
          eventoId: dados.eventoId,
          congregacaoId: dados.congregacaoId,
          liderNome: dados.liderNome,
          liderTelefone: dados.liderTelefone,
          observacoes: dados.observacoes || null,
        },
      })

      // Prender é o que impede dois líderes de prometerem a mesma peça: a
      // checagem acima só olha o saldo do instante, e duas solicitações
      // separadas leriam "1 disponível" as duas.
      for (const i of dados.itens) {
        await segurarEstoque(tx, i.variacaoId, i.quantidade)
        await tx.solicitacaoItem.create({
          data: {
            solicitacaoId: solicitacao.id,
            pessoaNome: i.pessoaNome,
            variacaoId: i.variacaoId,
            quantidade: i.quantidade,
          },
        })
      }
      return codigo
    })

    revalidatePath("/solicitacoes")
    revalidatePath("/estoque")
    return { ok: true, message: "Solicitação enviada!", codigo }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}

const STATUS_VALIDOS = [
  "ABERTA",
  "EM_PRODUCAO",
  "ATENDIDA",
  "CANCELADA",
] as const

/** Enquanto está nestes status a solicitação segura o estoque. */
const SEGURA_ESTOQUE: StatusSolicitacao[] = ["ABERTA", "EM_PRODUCAO"]

/**
 * Muda o status e acerta o estoque preso.
 *
 * Atendida e cancelada são terminais: soltam as peças e não voltam atrás.
 * Reabrir exigiria prender de novo, o que pode já não caber no saldo — em vez
 * de falhar no meio, o caminho é criar outra solicitação.
 */
export async function definirStatusSolicitacao(
  solicitacaoId: string,
  status: StatusSolicitacao
): Promise<ActionState> {
  await requireAuth()

  if (!STATUS_VALIDOS.includes(status)) {
    return { ok: false, message: "Status inválido." }
  }

  try {
    await db.$transaction(async (tx) => {
      const solicitacao = await tx.solicitacao.findUnique({
        where: { id: solicitacaoId },
        include: { itens: true },
      })
      if (!solicitacao) throw new Error("Solicitação não encontrada.")
      if (solicitacao.status === status) return

      const seguravaAntes = SEGURA_ESTOQUE.includes(solicitacao.status)
      const seguraDepois = SEGURA_ESTOQUE.includes(status)

      if (!seguravaAntes && seguraDepois) {
        throw new Error(
          "Solicitação atendida ou cancelada não volta a ficar aberta. Crie uma nova."
        )
      }
      if (seguravaAntes && !seguraDepois) {
        for (const item of solicitacao.itens) {
          await liberarEstoque(tx, item.variacaoId, item.quantidade)
        }
      }

      await tx.solicitacao.update({ where: { id: solicitacaoId }, data: { status } })
    })
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  revalidatePath("/solicitacoes")
  revalidatePath("/estoque")
  return { ok: true, message: "Status atualizado." }
}

export async function excluirSolicitacao(
  solicitacaoId: string
): Promise<ActionState> {
  await requireAuth()

  try {
    await db.$transaction(async (tx) => {
      const solicitacao = await tx.solicitacao.findUnique({
        where: { id: solicitacaoId },
        include: { itens: true },
      })
      if (!solicitacao) throw new Error("Solicitação não encontrada.")

      // Sem isto o estoque ficaria preso para sempre por uma linha que não existe mais.
      if (SEGURA_ESTOQUE.includes(solicitacao.status)) {
        for (const item of solicitacao.itens) {
          await liberarEstoque(tx, item.variacaoId, item.quantidade)
        }
      }
      await tx.solicitacao.delete({ where: { id: solicitacaoId } })
    })
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  revalidatePath("/solicitacoes")
  revalidatePath("/estoque")
  return { ok: true, message: "Solicitação excluída." }
}

const gerarPedidoSchema = z.object({
  eventoId: z.string().min(1, "Escolha o evento"),
  identificacao: z.string().trim().min(1, "Dê um nome ao pedido"),
  fornecedor: z.string().trim().optional(),
  dataPedido: z.date({ message: "Informe a data do pedido" }),
  dataPrevisaoEntrega: z.date({
    message: "Informe a data prevista de recebimento",
  }),
  precoPorPeca: z.number().int().positive("Informe o preço por peça"),
  precoVendaSugerido: z.number().int().nonnegative().nullable(),
  observacoes: z.string().trim().optional(),
})

/**
 * Transforma as solicitações ABERTAS de um evento em um pedido de produção.
 *
 * A consolidação é refeita aqui no servidor a partir do banco — o cliente manda
 * só os dados comerciais (preço, prazo, fornecedor). Assim uma solicitação que
 * chegou entre a renderização da tela e o clique não fica de fora, e ninguém
 * consegue forjar quantidades pelo formulário.
 */
export async function gerarPedidoDeSolicitacoes(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  await requireAuth()

  const vendaStr = ((formData.get("precoVendaSugerido") as string) ?? "").trim()
  const parsed = gerarPedidoSchema.safeParse({
    eventoId: formData.get("eventoId"),
    identificacao: formData.get("identificacao"),
    fornecedor: (formData.get("fornecedor") as string) || undefined,
    dataPedido: parseDataLocal((formData.get("dataPedido") as string) ?? ""),
    dataPrevisaoEntrega: parseDataLocal(
      (formData.get("dataPrevisaoEntrega") as string) ?? ""
    ),
    precoPorPeca: parseBRL((formData.get("precoPorPeca") as string) ?? "") ?? 0,
    precoVendaSugerido: vendaStr === "" ? null : parseBRL(vendaStr),
    observacoes: (formData.get("observacoes") as string) || undefined,
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data

  const solicitacoes = await db.solicitacao.findMany({
    where: { eventoId: dados.eventoId, status: "ABERTA" },
    include: {
      itens: {
        include: {
          variacao: {
            include: {
              produto: {
                select: { nome: true, modeloId: true, precoVenda: true },
              },
            },
          },
        },
      },
    },
  })
  if (solicitacoes.length === 0) {
    return {
      ok: false,
      message: "Não há solicitações abertas neste evento para gerar pedido.",
    }
  }

  const { itens, naoProduziveis, totalPecas } =
    consolidarParaProducao(solicitacoes)
  if (itens.length === 0) {
    return {
      ok: false,
      message:
        "Nenhuma peça solicitada pode virar item de produção — os produtos não têm modelo cadastrado.",
    }
  }

  await db.$transaction(async (tx) => {
    await tx.pedidoProducao.create({
      data: {
        identificacao: dados.identificacao,
        fornecedor: dados.fornecedor || null,
        eventoId: dados.eventoId,
        dataPedido: dados.dataPedido,
        dataPrevisaoEntrega: dados.dataPrevisaoEntrega,
        precoPorPeca: dados.precoPorPeca,
        precoVendaSugerido: dados.precoVendaSugerido,
        observacoes: dados.observacoes || null,
        itens: {
          create: itens.map((i) => ({
            modeloId: i.modeloId,
            cor: i.cor,
            tamanho: i.tamanho,
            quantidadePedida: i.quantidadePedida,
          })),
        },
      },
    })
    // As solicitações atendidas saem de "aberta" para não entrarem num
    // segundo pedido; o histórico nominal fica preservado.
    await tx.solicitacao.updateMany({
      where: { id: { in: solicitacoes.map((s) => s.id) } },
      data: { status: "EM_PRODUCAO" },
    })
  })

  revalidatePath("/solicitacoes")
  revalidatePath("/pedidos")
  revalidatePath("/dashboard")

  const sobra = naoProduziveis.reduce((acc, n) => acc + n.quantidade, 0)
  return {
    ok: true,
    message:
      `Pedido criado com ${totalPecas} peça(s) de ${solicitacoes.length} solicitação(ões).` +
      (sobra > 0
        ? ` ${sobra} peça(s) ficaram de fora por não terem modelo cadastrado.`
        : ""),
  }
}

/**
 * Solta o estoque preso por solicitações abertas de eventos que já passaram.
 *
 * Sem isto um líder que pede e some deixaria a peça presa para sempre: ninguém
 * mais consegue solicitá-la e ela também nunca é entregue. Roda ao abrir a
 * lista de solicitações, como a reserva já faz.
 *
 * `EM_PRODUCAO` fica de fora de propósito — já existe peça encomendada por
 * causa dela, e cancelar sozinho descasaria a solicitação do pedido.
 */
export async function liberarSolicitacoesVencidas(): Promise<number> {
  // Compara com o início de hoje: um evento que acontece hoje ainda não venceu.
  const inicioDeHoje = new Date()
  inicioDeHoje.setHours(0, 0, 0, 0)

  const vencidas = await db.solicitacao.findMany({
    where: {
      status: "ABERTA",
      evento: {
        OR: [
          { dataFim: { lt: inicioDeHoje } },
          { dataFim: null, dataInicio: { lt: inicioDeHoje } },
        ],
      },
    },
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

  revalidatePath("/estoque")
  return vencidas.length
}
