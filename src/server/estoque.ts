"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import type { Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { parseBRL } from "@/lib/money"
import { diaDeHoje, horaDeBrasilia } from "@/lib/data"
import { ErroDeNegocio, mensagemDeFalha } from "@/lib/erros"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import type { ActionState } from "./action-state"

type Tx = Prisma.TransactionClient

async function somarAoEstoque(tx: Tx, variacaoId: string, quantidade: number) {
  const { count } = await tx.variacao.updateMany({
    where: { id: variacaoId },
    data: { estoqueAtual: { increment: quantidade } },
  })
  if (count === 0) throw new ErroDeNegocio("Produto não encontrado.")
}

const entradaSchema = z.object({
  variacaoId: z.string().min(1, "Selecione o produto"),
  quantidade: z
    .number({ message: "Informe a quantidade" })
    .int("Quantidade deve ser um número inteiro")
    .positive("Quantidade deve ser maior que zero")
    .max(100_000, "Quantidade alta demais"),
  custoUnitario: z
    .number({ message: "Informe o custo unitário do lote" })
    .int()
    .positive("Custo unitário deve ser maior que zero"),
  data: z.date({ message: "Informe a data" }),
  observacao: z.string().trim().optional(),
})

/** Entrada de produção: soma ao estoque com o custo unitário do lote. */
export async function registrarEntrada(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("estoque.movimentar")
  if (!acesso.ok) return acesso

  // Entrada de outro dia fica no meio do dia; a de hoje, na hora em que foi feita.
  const dia = (formData.get("data") as string) || diaDeHoje()
  const data = dia === diaDeHoje() ? new Date() : horaDeBrasilia(dia, "12:00:00")

  const custo = parseBRL((formData.get("custoUnitario") as string) ?? "")
  const parsed = entradaSchema.safeParse({
    variacaoId: formData.get("variacaoId"),
    quantidade: Number(formData.get("quantidade")),
    custoUnitario: custo ?? undefined,
    data,
    observacao: (formData.get("observacao") as string) || undefined,
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }

  const { variacaoId, quantidade, observacao } = parsed.data

  try {
    await db.$transaction(async (tx) => {
      await somarAoEstoque(tx, variacaoId, quantidade)
      await tx.movimentacaoEstoque.create({
        data: {
          variacaoId,
          tipo: "ENTRADA",
          origem: "PRODUCAO",
          quantidade,
          custoUnitario: parsed.data.custoUnitario,
          data: parsed.data.data,
          observacao: observacao || null,
          usuarioId: acesso.usuario.id,
        },
      })
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "registrarEntrada") }
  }

  revalidatePath("/estoque")
  revalidatePath("/estoque/movimentacoes")
  revalidatePath("/produtos")
  return { ok: true, message: "Entrada registrada." }
}

const ajusteSchema = z.object({
  variacaoId: z.string().min(1, "Selecione o produto"),
  tipo: z.enum(["AJUSTE_ENTRADA", "AJUSTE_SAIDA"]),
  quantidade: z
    .number({ message: "Informe a quantidade" })
    .int("Quantidade deve ser um número inteiro")
    .positive("Quantidade deve ser maior que zero")
    .max(100_000, "Quantidade alta demais"),
  observacao: z
    .string({ message: "Informe o motivo do ajuste" })
    .trim()
    .min(1, "Informe o motivo do ajuste")
    .max(300, "Motivo longo demais"),
})

/**
 * Ajuste manual, sempre com motivo. A saída só alcança o que está livre: não
 * mexe nas peças reservadas nem deixa o saldo negativo.
 */
export async function registrarAjuste(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("estoque.movimentar")
  if (!acesso.ok) return acesso

  const parsed = ajusteSchema.safeParse({
    variacaoId: formData.get("variacaoId"),
    tipo: formData.get("tipo"),
    quantidade: Number(formData.get("quantidade")),
    observacao: formData.get("observacao"),
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }

  const { variacaoId, tipo, quantidade, observacao } = parsed.data

  try {
    await liberarReservasVencidas()
    await db.$transaction(async (tx) => {
      if (tipo === "AJUSTE_SAIDA") {
        // A condição vai no próprio UPDATE: dois ajustes juntos não passam os dois.
        const baixa = await tx.$executeRaw`
          UPDATE "Variacao"
          SET "estoqueAtual" = "estoqueAtual" - ${quantidade}
          WHERE "id" = ${variacaoId}
            AND "estoqueAtual" - "estoqueReservado" >= ${quantidade}
        `
        if (baixa === 0) {
          const v = await tx.variacao.findUnique({ where: { id: variacaoId } })
          if (!v) throw new ErroDeNegocio("Produto não encontrado.")
          throw new ErroDeNegocio(
            `Só é possível retirar ${Math.max(0, v.estoqueAtual - v.estoqueReservado)}: o saldo é ${v.estoqueAtual} e ${v.estoqueReservado} está reservado.`
          )
        }
      } else {
        await somarAoEstoque(tx, variacaoId, quantidade)
      }
      await tx.movimentacaoEstoque.create({
        data: {
          variacaoId,
          tipo,
          origem: "AJUSTE_MANUAL",
          quantidade,
          observacao,
          usuarioId: acesso.usuario.id,
        },
      })
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "registrarAjuste") }
  }

  revalidatePath("/estoque")
  revalidatePath("/estoque/movimentacoes")
  revalidatePath("/produtos")
  return { ok: true, message: "Ajuste registrado." }
}
