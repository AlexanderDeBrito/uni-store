"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { deCampoDataHora, parseDataLocal } from "@/lib/data"
import type { ActionState } from "./action-state"

/**
 * Dados descritivos do evento. Datas e status NÃO entram aqui: eles são
 * editados em "Configurar link", junto do prazo de reserva.
 */
const eventoSchema = z.object({
  id: z.string().optional(),
  nome: z.string().trim().min(1, "Informe o nome do evento"),
  descricao: z.string().trim().optional(),
  local: z.string().trim().optional(),
})

function gerarSlug(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
}

/**
 * Cria ou edita um evento.
 *
 * Na criação a data de início é pedida porque a coluna é NOT NULL — um evento
 * não existe sem ela. Na edição só mudam nome/descrição/local e as peças do
 * link; data e status ficam em "Configurar link".
 */
export async function salvarEvento(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("eventos.gerenciar")
  if (!acesso.ok) return acesso

  const id = (formData.get("id") as string) || undefined
  const parsed = eventoSchema.safeParse({
    id,
    nome: formData.get("nome"),
    descricao: (formData.get("descricao") as string) || undefined,
    local: (formData.get("local") as string) || undefined,
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const { nome, descricao, local } = parsed.data

  const dados = {
    nome,
    descricao: descricao || null,
    local: local || null,
  }

  try {
    if (id) {
      // As peças chegam por inputs escondidos, então continuam sendo enviadas
      // mesmo com a aba "Peças" fechada — senão salvar os dados apagaria tudo.
      const variacaoIds = formData.getAll("variacaoIds").map(String)
      await db.$transaction(async (tx) => {
        await tx.evento.update({ where: { id }, data: dados })
        await tx.eventoProduto.deleteMany({ where: { eventoId: id } })
        if (variacaoIds.length > 0) {
          await tx.eventoProduto.createMany({
            data: variacaoIds.map((variacaoId) => ({ eventoId: id, variacaoId })),
          })
        }
      })
    } else {
      const dataInicio = parseDataLocal(
        (formData.get("dataInicio") as string) ?? ""
      )
      if (!dataInicio) {
        return { ok: false, message: "Informe a data de início" }
      }
      // slug único: acrescenta sufixo numérico se já existir
      const base = gerarSlug(nome) || "evento"
      let slug = base
      for (let i = 2; await db.evento.findUnique({ where: { slug } }); i++) {
        slug = `${base}-${i}`
      }
      await db.evento.create({
        data: { ...dados, slug, dataInicio, status: "PLANEJADO" },
      })
    }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, message: "Já existe um evento com esse identificador." }
    }
    throw e
  }

  revalidatePath("/eventos")
  return {
    ok: true,
    message: id
      ? "Evento atualizado."
      : "Evento criado. O link de pedido do líder nasce fechado: publique em “Configurar link”.",
  }
}

/** Vazio = sem data; preenchido errado é recusado, nunca vira "sem prazo". */
const dataHoraOpcional = (mensagem: string) =>
  z.string().transform((valor, ctx) => {
    if (valor === "") return null
    const data = deCampoDataHora(valor)
    if (!data) ctx.addIssue({ code: "custom", message: mensagem })
    return data
  })

const linkSchema = z.object({
  eventoId: z.string().min(1),
  pedidoPublicado: z.boolean(),
  pedidoAbreEm: dataHoraOpcional("Data de abertura dos pedidos inválida"),
  pedidoFechaEm: dataHoraOpcional("Data de fechamento dos pedidos inválida"),
  pedidoMaxPecas: z
    .number({ message: "Limite de peças inválido" })
    .int("Limite de peças inválido")
    .min(1, "O limite de peças deve ser maior que zero")
    .max(1_000_000, "Limite de peças alto demais")
    .nullable(),
  prazoReserva: z.string().optional(), // datetime-local: "2026-08-20T18:00"
  dataInicio: z.date({ message: "Informe a data de início" }),
  dataFim: z.string().optional(),
  status: z.enum(["PLANEJADO", "ATIVO", "ENCERRADO"]),
})

/**
 * Agenda e disponibilidade do evento: quando ele acontece, se está aberto, até
 * quando o link aceita reservas e se o link do líder está publicado. As peças do link são escolhidas na aba
 * "Peças" da edição do evento.
 */
export async function configurarLinkReserva(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("eventos.gerenciar")
  if (!acesso.ok) return acesso

  const maxPecas = ((formData.get("pedidoMaxPecas") as string) ?? "").trim()
  const parsed = linkSchema.safeParse({
    eventoId: formData.get("eventoId"),
    prazoReserva: (formData.get("prazoReserva") as string) || undefined,
    dataInicio: parseDataLocal((formData.get("dataInicio") as string) ?? ""),
    dataFim: (formData.get("dataFim") as string) || undefined,
    status: formData.get("status"),
    pedidoPublicado: formData.get("pedidoPublicado") === "on",
    pedidoAbreEm: (formData.get("pedidoAbreEm") as string) ?? "",
    pedidoFechaEm: (formData.get("pedidoFechaEm") as string) ?? "",
    pedidoMaxPecas: maxPecas === "" ? null : Number(maxPecas),
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const { eventoId, prazoReserva, dataInicio, dataFim, status, ...pedido } =
    parsed.data
  if (
    pedido.pedidoAbreEm &&
    pedido.pedidoFechaEm &&
    pedido.pedidoFechaEm <= pedido.pedidoAbreEm
  ) {
    return {
      ok: false,
      message: "O fechamento dos pedidos precisa ser depois da abertura.",
    }
  }

  await db.evento.update({
    where: { id: eventoId },
    data: {
      dataInicio,
      dataFim: parseDataLocal(dataFim ?? ""),
      // datetime-local não traz fuso: interpretar como horário local.
      prazoReserva: prazoReserva ? new Date(prazoReserva) : null,
      status,
      ...pedido,
    },
  })

  revalidatePath("/eventos")
  return { ok: true, message: "Configuração do link salva." }
}

/**
 * Duplica um evento (estrutura, sem vendas/reservas), como pede o PRD. O link do
 * líder da cópia nasce fechado, como o de todo evento novo.
 */
export async function duplicarEvento(id: string): Promise<ActionState> {
  const acesso = await exigirNaAction("eventos.gerenciar")
  if (!acesso.ok) return acesso

  const origem = await db.evento.findUnique({ where: { id } })
  if (!origem) return { ok: false, message: "Evento não encontrado." }

  const nome = `${origem.nome} (cópia)`
  const base = gerarSlug(nome)
  let slug = base
  for (let i = 2; await db.evento.findUnique({ where: { slug } }); i++) {
    slug = `${base}-${i}`
  }

  await db.evento.create({
    data: {
      nome,
      slug,
      descricao: origem.descricao,
      local: origem.local,
      dataInicio: origem.dataInicio,
      dataFim: origem.dataFim,
      prazoReserva: origem.prazoReserva,
      status: "PLANEJADO",
    },
  })

  revalidatePath("/eventos")
  return { ok: true, message: "Evento duplicado." }
}
