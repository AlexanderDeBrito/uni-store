"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { urlDoBucket } from "@/lib/storage"
import { parseBRL } from "@/lib/money"
import { parseDataLocal } from "@/lib/data"
import type { ActionState } from "./action-state"

const itemSchema = z.object({
  modeloId: z.string().min(1, "Selecione o modelo do item"),
  cor: z.string().trim().min(1, "Informe a cor do item"),
  tamanho: z.string().trim().min(1, "Informe o tamanho do item"),
  quantidadePedida: z.number().int().positive("Quantidade inválida"),
})

const pedidoSchema = z.object({
  identificacao: z.string().trim().min(1, "Dê um nome ao pedido"),
  fornecedor: z.string().trim().optional(),
  eventoId: z.string().optional(),
  dataPedido: z.date({ message: "Informe a data do pedido" }),
  dataPrevisaoEntrega: z.date({
    message: "Informe a data prevista de recebimento",
  }),
  precoPorPeca: z.number().int().positive("Informe o preço por peça"),
  precoVendaSugerido: z.number().int().nonnegative().nullable(),
  observacoes: z.string().trim().optional(),
  itens: z.array(itemSchema).min(1, "Adicione pelo menos um item"),
})

/** Cria o pedido de produção com seus itens e (opcionalmente) a arte. */
export async function criarPedido(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  let itens: unknown
  try {
    itens = JSON.parse((formData.get("itens") as string) || "[]")
  } catch {
    return { ok: false, message: "Itens inválidos." }
  }

  const preco = parseBRL((formData.get("precoPorPeca") as string) ?? "")
  const vendaStr = ((formData.get("precoVendaSugerido") as string) ?? "").trim()
  const precoVenda = vendaStr === "" ? null : parseBRL(vendaStr)

  const parsed = pedidoSchema.safeParse({
    identificacao: formData.get("identificacao"),
    fornecedor: (formData.get("fornecedor") as string) || undefined,
    eventoId: (formData.get("eventoId") as string) || undefined,
    dataPedido: parseDataLocal((formData.get("dataPedido") as string) ?? ""),
    dataPrevisaoEntrega: parseDataLocal(
      (formData.get("dataPrevisaoEntrega") as string) ?? ""
    ),
    precoPorPeca: preco ?? 0,
    precoVendaSugerido: precoVenda,
    observacoes: (formData.get("observacoes") as string) || undefined,
    itens,
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data

  // A arte já foi enviada direto ao Storage pelo navegador; aqui chega só a URL.
  const arteUrl = (formData.get("arteUrl") as string) || ""
  if (arteUrl && !urlDoBucket(arteUrl)) {
    return { ok: false, message: "Arquivo de arte inválido." }
  }

  await db.pedidoProducao.create({
    data: {
      identificacao: dados.identificacao,
      fornecedor: dados.fornecedor || null,
      eventoId: dados.eventoId || null,
      dataPedido: dados.dataPedido,
      dataPrevisaoEntrega: dados.dataPrevisaoEntrega,
      precoPorPeca: dados.precoPorPeca,
      precoVendaSugerido: dados.precoVendaSugerido,
      observacoes: dados.observacoes || null,
      ...(arteUrl && {
        arteUrl,
        arteNome: (formData.get("arteNome") as string) || null,
        arteTipo: (formData.get("arteTipo") as string) || null,
      }),
      itens: { create: dados.itens },
    },
  })

  revalidatePath("/pedidos")
  revalidatePath("/dashboard")
  return { ok: true, message: "Pedido de produção registrado." }
}

const recebimentoSchema = z.array(
  z.object({
    itemId: z.string().min(1),
    quantidadeRecebida: z.number().int().nonnegative(),
  })
)

/**
 * Confirma (total ou parcialmente) o recebimento: lança a diferença no estoque,
 * criando a SKU automaticamente quando ela ainda não existe.
 */
export async function confirmarRecebimento(
  pedidoId: string,
  recebimentos: { itemId: string; quantidadeRecebida: number }[]
): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = recebimentoSchema.safeParse(recebimentos)
  if (!parsed.success) {
    return { ok: false, message: "Quantidades inválidas." }
  }

  try {
    await db.$transaction(async (tx) => {
      const pedido = await tx.pedidoProducao.findUnique({
        where: { id: pedidoId },
        include: { itens: true },
      })
      if (!pedido) throw new Error("Pedido não encontrado.")
      if (pedido.status === "CANCELADO") {
        throw new Error("Pedido cancelado não pode receber entrada.")
      }

      for (const rec of parsed.data) {
        const item = pedido.itens.find((i) => i.id === rec.itemId)
        if (!item) continue

        // Só entra no estoque o que ainda não tinha sido recebido antes.
        const delta = rec.quantidadeRecebida - item.quantidadeRecebida
        if (delta === 0) continue
        if (delta < 0) {
          throw new Error(
            "A quantidade recebida não pode ser menor que a já registrada."
          )
        }

        // Reaproveita o produto do modelo; cria um se ainda não existir.
        let produto = await tx.produto.findFirst({
          where: { modeloId: item.modeloId },
          orderBy: { criadoEm: "asc" },
        })
        if (!produto) {
          const modelo = await tx.modelo.findUnique({
            where: { id: item.modeloId },
          })
          produto = await tx.produto.create({
            data: {
              nome: modelo?.nome ?? "Produto",
              categoria: "VESTUARIO",
              modeloId: item.modeloId,
              precoVenda: pedido.precoVendaSugerido ?? 0,
              custoReferencia: pedido.precoPorPeca,
            },
          })
        }

        // A cor/tamanho recebida vira uma variação do produto.
        let variacao = await tx.variacao.findUnique({
          where: {
            produtoId_cor_tamanho: {
              produtoId: produto.id,
              cor: item.cor,
              tamanho: item.tamanho,
            },
          },
        })
        if (!variacao) {
          variacao = await tx.variacao.create({
            data: { produtoId: produto.id, cor: item.cor, tamanho: item.tamanho },
          })
        }

        await tx.variacao.update({
          where: { id: variacao.id },
          data: { estoqueAtual: { increment: delta } },
        })
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId: variacao.id,
            tipo: "ENTRADA",
            origem: "PRODUCAO",
            quantidade: delta,
            custoUnitario: pedido.precoPorPeca,
            pedidoId: pedido.id,
            observacao: `Recebimento do pedido ${pedido.identificacao}`,
            usuarioId: acesso.usuario.id,
          },
        })
        await tx.pedidoProducaoItem.update({
          where: { id: item.id },
          data: { quantidadeRecebida: rec.quantidadeRecebida },
        })
      }

      const atualizado = await tx.pedidoProducaoItem.findMany({
        where: { pedidoId },
      })
      const completo = atualizado.every(
        (i) => i.quantidadeRecebida >= i.quantidadePedida
      )
      const algumRecebido = atualizado.some((i) => i.quantidadeRecebida > 0)

      await tx.pedidoProducao.update({
        where: { id: pedidoId },
        data: {
          status: completo
            ? "RECEBIDO"
            : algumRecebido
              ? "RECEBIDO_PARCIAL"
              : "ENCOMENDADO",
          dataRecebimento: algumRecebido ? new Date() : null,
        },
      })
    })
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  revalidatePath("/pedidos")
  revalidatePath("/estoque")
  revalidatePath("/produtos")
  revalidatePath("/dashboard")
  return {
    ok: true,
    message: "Recebimento confirmado — estoque atualizado.",
  }
}

export async function cancelarPedido(pedidoId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const pedido = await db.pedidoProducao.findUnique({
    where: { id: pedidoId },
    include: { itens: true },
  })
  if (!pedido) return { ok: false, message: "Pedido não encontrado." }
  if (pedido.itens.some((i) => i.quantidadeRecebida > 0)) {
    return {
      ok: false,
      message: "Não é possível cancelar: já há peças recebidas no estoque.",
    }
  }

  await db.pedidoProducao.update({
    where: { id: pedidoId },
    data: { status: "CANCELADO" },
  })

  revalidatePath("/pedidos")
  return { ok: true, message: "Pedido cancelado." }
}
