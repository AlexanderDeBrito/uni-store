"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import type { StatusPedidoProducao } from "@prisma/client"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { chaveDaCor, padronizarCores } from "@/lib/cores"
import { ErroDeNegocio, mensagemDeFalha } from "@/lib/erros"
import { calcularSobra, exigirPassagem, precoDoItem } from "@/lib/pedidos"
import { lancarEntradas, travarPedido } from "@/lib/recebimento"
import { urlDoBucket } from "@/lib/storage"
import { parseBRL } from "@/lib/money"
import { parseDataLocal } from "@/lib/data"
import type { ActionState } from "./action-state"

const MAXIMO_DE_PECAS = 100_000

const itemSchema = z.object({
  modeloId: z.string().min(1, "Selecione o modelo do item"),
  cor: z.string().trim().min(1, "Informe a cor do item"),
  tamanho: z.string().trim().min(1, "Escolha o tamanho do item"),
  quantidadePedida: z
    .number({ message: "Quantidade inválida" })
    .int("Quantidade deve ser um número inteiro")
    .positive("Quantidade deve ser maior que zero")
    .max(MAXIMO_DE_PECAS, "Quantidade alta demais"),
  /** Como digitado. Vazio = usa o preço por peça do pedido. */
  precoUnitario: z.string().optional(),
})

const pedidoSchema = z
  .object({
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
  .refine((p) => p.dataPrevisaoEntrega >= p.dataPedido, {
    message: "A previsão de recebimento não pode ser antes da data do pedido",
  })

function revalidarPedidos() {
  revalidatePath("/pedidos")
  revalidatePath("/dashboard")
}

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
  if (vendaStr !== "" && precoVenda === null) {
    return { ok: false, message: "Preço de venda sugerido inválido." }
  }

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

  const comPreco: (Omit<(typeof dados.itens)[number], "precoUnitario"> & {
    precoUnitario: number
  })[] = []
  for (const item of dados.itens) {
    const proprio = item.precoUnitario?.trim() ?? ""
    const precoUnitario = proprio === "" ? dados.precoPorPeca : parseBRL(proprio)
    if (!precoUnitario) {
      return {
        ok: false,
        message: `Preço inválido no item ${item.cor} — ${item.tamanho}.`,
      }
    }
    comPreco.push({ ...item, precoUnitario })
  }

  const chaves = comPreco.map(
    (i) => `${i.modeloId}|${chaveDaCor(i.cor)}|${i.tamanho}`
  )
  if (new Set(chaves).size !== chaves.length) {
    return {
      ok: false,
      message:
        "Há itens repetidos (mesmo modelo, cor e tamanho). Junte as quantidades em uma linha.",
    }
  }

  // A arte já foi enviada direto ao Storage pelo navegador; aqui chega só a URL.
  const arteUrl = (formData.get("arteUrl") as string) || ""
  if (arteUrl && !urlDoBucket(arteUrl)) {
    return { ok: false, message: "Arquivo de arte inválido." }
  }

  try {
    await db.$transaction(async (tx) => {
      const nomeDaCor = await padronizarCores(tx, comPreco.map((i) => i.cor))
      await tx.pedidoProducao.create({
        data: {
          identificacao: dados.identificacao,
          fornecedor: dados.fornecedor || null,
          eventoId: dados.eventoId || null,
          dataPedido: dados.dataPedido,
          dataPrevisaoEntrega: dados.dataPrevisaoEntrega,
          precoPorPeca: dados.precoPorPeca,
          precoVendaSugerido: dados.precoVendaSugerido,
          observacoes: dados.observacoes || null,
          criadoPorId: acesso.usuario.id,
          ...(arteUrl && {
            arteUrl,
            arteNome: (formData.get("arteNome") as string) || null,
            arteTipo: (formData.get("arteTipo") as string) || null,
          }),
          itens: {
            create: comPreco.map((i) => ({ ...i, cor: nomeDaCor(i.cor) })),
          },
        },
      })
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "criarPedido") }
  }

  revalidarPedidos()
  return { ok: true, message: "Pedido de produção registrado." }
}

const quantidadeSchema = z
  .number({ message: "Informe a quantidade" })
  .int("Quantidade deve ser um número inteiro")
  .nonnegative("Quantidade não pode ser negativa")
  .max(MAXIMO_DE_PECAS, "Quantidade alta demais")

const recebimentoSchema = z.object({
  pedidoId: z.string().min(1),
  /** Gerada ao abrir a contagem: o mesmo envio repetido entra uma vez só. */
  chaveIdempotencia: z.uuid(),
  /** Quantos recebimentos a tela mostrava: se mudou, a contagem é refeita. */
  recebimentosVistos: z.number().int().nonnegative(),
  observacao: z.string().trim().max(500, "Observação longa demais").optional(),
  confirmarSobra: z.boolean().optional(),
  itens: z
    .array(
      z.object({
        itemId: z.string().min(1),
        boa: quantidadeSchema,
        avariada: quantidadeSchema,
        motivoAvaria: z.string().trim().max(200, "Motivo longo demais").optional(),
      })
    )
    .min(1, "Informe o que chegou")
    .refine(
      (itens) => new Set(itens.map((i) => i.itemId)).size === itens.length,
      "Há itens repetidos na contagem"
    )
    .refine(
      (itens) => itens.some((i) => i.boa + i.avariada > 0),
      "Informe a quantidade de pelo menos um item"
    )
    .refine(
      (itens) => itens.every((i) => i.avariada === 0 || i.motivoAvaria),
      "Informe o motivo da avaria"
    ),
})

export type RecebimentoPayload = z.infer<typeof recebimentoSchema>
export type RecebimentoResult = ActionState & {
  /** Este envio já tinha entrado antes; nada foi somado agora. */
  repetido?: boolean
  /** Chegou mais do que o pedido: falta a confirmação de quem conta. */
  pedeConfirmacao?: boolean
}

const JA_REGISTRADO: RecebimentoResult = {
  ok: true,
  repetido: true,
  message: "Este recebimento já estava registrado; nada foi duplicado.",
}

/** Chave repetida com quantidades diferentes é outra contagem, não um reenvio. */
function mesmaContagem(
  gravados: {
    pedidoItemId: string
    quantidadeBoa: number
    quantidadeAvariada: number
  }[],
  enviados: { itemId: string; boa: number; avariada: number }[]
): boolean {
  const contados = enviados.filter((c) => c.boa + c.avariada > 0)
  return (
    contados.length === gravados.length &&
    contados.every((c) =>
      gravados.some(
        (g) =>
          g.pedidoItemId === c.itemId &&
          g.quantidadeBoa === c.boa &&
          g.quantidadeAvariada === c.avariada
      )
    )
  )
}

/**
 * Registra uma contagem do que chegou. Só as peças boas entram no estoque; as
 * avariadas ficam no recebimento, com o motivo. O pedido continua aberto até
 * todas as peças pedidas chegarem boas ou alguém encerrar com falta.
 */
export async function confirmarRecebimento(
  payload: RecebimentoPayload
): Promise<RecebimentoResult> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = recebimentoSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data
  const usuarioId = acesso.usuario.id

  let resultado: RecebimentoResult
  try {
    resultado = await db.$transaction(async (tx): Promise<RecebimentoResult> => {
      if (!(await travarPedido(tx, dados.pedidoId))) {
        throw new ErroDeNegocio("Pedido não encontrado.")
      }
      // Depois da trava: o envio repetido esperou aqui e já enxerga o primeiro.
      const anterior = await tx.recebimento.findUnique({
        where: { chaveIdempotencia: dados.chaveIdempotencia },
        select: { pedidoId: true, itens: true },
      })
      if (anterior) {
        if (
          anterior.pedidoId === dados.pedidoId &&
          mesmaContagem(anterior.itens, dados.itens)
        ) {
          return JA_REGISTRADO
        }
        throw new ErroDeNegocio("Contagem inválida. Abra o recebimento de novo.")
      }

      const pedido = await tx.pedidoProducao.findUniqueOrThrow({
        where: { id: dados.pedidoId },
        include: { itens: true, _count: { select: { recebimentos: true } } },
      })
      exigirPassagem(pedido.status, "RECEBIDO_PARCIAL")
      if (pedido._count.recebimentos !== dados.recebimentosVistos) {
        throw new ErroDeNegocio(
          "Outro recebimento deste pedido foi registrado enquanto você contava. Feche, abra de novo e confira o que falta."
        )
      }

      const porId = new Map(pedido.itens.map((i) => [i.id, i]))
      const contados = dados.itens
        .filter((c) => c.boa + c.avariada > 0)
        .map((c) => {
          const item = porId.get(c.itemId)
          if (!item) {
            throw new ErroDeNegocio("Há um item que não pertence a este pedido.")
          }
          const sobra = calcularSobra({
            pedida: item.quantidadePedida,
            jaRecebida: item.quantidadeRecebida,
            boa: c.boa,
          })
          return { ...c, item, sobra }
        })
      if (dados.itens.some((c) => !porId.has(c.itemId))) {
        throw new ErroDeNegocio("Há um item que não pertence a este pedido.")
      }

      const sobra = contados.reduce((acc, c) => acc + c.sobra, 0)
      if (sobra > 0 && !dados.confirmarSobra) {
        return {
          ok: false,
          pedeConfirmacao: true,
          message: `Chegaram ${sobra} peça(s) a mais do que o pedido. Confirme a sobra para lançar.`,
        }
      }

      const recebimento = await tx.recebimento.create({
        data: {
          chaveIdempotencia: dados.chaveIdempotencia,
          pedidoId: pedido.id,
          usuarioId,
          observacao: dados.observacao || null,
          itens: {
            create: contados.map((c) => ({
              pedidoItemId: c.item.id,
              quantidadeBoa: c.boa,
              quantidadeAvariada: c.avariada,
              motivoAvaria: c.avariada > 0 ? c.motivoAvaria : null,
              quantidadeSobra: c.sobra,
            })),
          },
        },
      })

      const boas = contados.filter((c) => c.boa > 0)
      const { semPreco } = await lancarEntradas(
        tx,
        boas.map((c) => ({
          modeloId: c.item.modeloId,
          cor: c.item.cor,
          tamanho: c.item.tamanho,
          quantidade: c.boa,
          custoUnitario: precoDoItem(c.item, pedido),
        })),
        {
          pedidoId: pedido.id,
          recebimentoId: recebimento.id,
          usuarioId,
          observacao: `Recebimento do pedido ${pedido.identificacao}`,
          precoVendaSugerido: pedido.precoVendaSugerido,
        }
      )
      for (const c of boas) {
        await tx.pedidoProducaoItem.update({
          where: { id: c.item.id },
          data: { quantidadeRecebida: { increment: c.boa } },
        })
      }

      const agora = new Map(boas.map((c) => [c.item.id, c.boa]))
      const completo = pedido.itens.every(
        (i) => i.quantidadeRecebida + (agora.get(i.id) ?? 0) >= i.quantidadePedida
      )
      const status: StatusPedidoProducao = completo
        ? "RECEBIDO"
        : "RECEBIDO_PARCIAL"
      exigirPassagem(pedido.status, status)
      await tx.pedidoProducao.update({
        where: { id: pedido.id },
        data: { status, dataRecebimento: new Date() },
      })

      const pecas = boas.reduce((acc, c) => acc + c.boa, 0)
      const avariadas = contados.reduce((acc, c) => acc + c.avariada, 0)
      return {
        ok: true,
        message:
          `Recebimento registrado: ${pecas} peça(s) no estoque` +
          (avariadas > 0 ? `, ${avariadas} avariada(s) fora dele.` : ".") +
          (semPreco > 0
            ? " Há produto novo sem preço de venda: defina em Produtos."
            : ""),
      }
      // Folga para esperar outra contagem do mesmo pedido terminar.
    }, { timeout: 20_000 })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "confirmarRecebimento") }
  }

  if (resultado.ok) {
    revalidarPedidos()
    revalidatePath("/estoque")
    revalidatePath("/estoque/movimentacoes")
    revalidatePath("/produtos")
  }
  return resultado
}

/** Muda o status com o pedido travado, só se a passagem for permitida. */
async function mudarStatus(
  pedidoId: unknown,
  para: StatusPedidoProducao,
  dados: { encerradoPorId?: string; motivoEncerramento?: string } = {}
): Promise<ActionState> {
  if (typeof pedidoId !== "string") {
    return { ok: false, message: "Pedido não encontrado." }
  }
  try {
    await db.$transaction(async (tx) => {
      if (!(await travarPedido(tx, pedidoId))) {
        throw new ErroDeNegocio("Pedido não encontrado.")
      }
      const pedido = await tx.pedidoProducao.findUniqueOrThrow({
        where: { id: pedidoId },
        select: { status: true },
      })
      exigirPassagem(pedido.status, para)
      await tx.pedidoProducao.update({
        where: { id: pedidoId },
        data: {
          status: para,
          ...dados,
          ...(dados.encerradoPorId && { encerradoEm: new Date() }),
        },
      })
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, `pedido para ${para}`) }
  }
  revalidarPedidos()
  return { ok: true }
}

/** O fornecedor começou a fazer as peças. */
export async function iniciarProducao(pedidoId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const res = await mudarStatus(pedidoId, "EM_PRODUCAO")
  return res.ok ? { ok: true, message: "Pedido em produção." } : res
}

/** Só enquanto nada chegou. Depois disso, `encerrarComFalta`. */
export async function cancelarPedido(pedidoId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const res = await mudarStatus(pedidoId, "CANCELADO", {
    encerradoPorId: acesso.usuario.id,
  })
  return res.ok ? { ok: true, message: "Pedido cancelado." } : res
}

/** Fecha o pedido sem esperar o resto. O que já entrou no estoque fica. */
export async function encerrarComFalta(
  pedidoId: string,
  motivo: string
): Promise<ActionState> {
  const acesso = await exigirNaAction("producao.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = z.string().trim().min(1).max(300).safeParse(motivo)
  if (!parsed.success) {
    return { ok: false, message: "Informe o motivo da falta (até 300 letras)." }
  }

  const res = await mudarStatus(pedidoId, "ENCERRADO", {
    encerradoPorId: acesso.usuario.id,
    motivoEncerramento: parsed.data,
  })
  return res.ok ? { ok: true, message: "Pedido encerrado com falta." } : res
}
