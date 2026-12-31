"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import { Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { deCampoDataHora, parseDataLocal } from "@/lib/data"
import type { ActionState } from "./action-state"

/**
 * Dados descritivos do evento. Datas e status NÃO entram aqui: eles são
 * editados em "Configurar links", junto do prazo de reserva.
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
 * link; data e status ficam em "Configurar links".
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
      : "Evento criado como Planejado, com os dois links fechados. Publique em “Configurar links”.",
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

const inteiroOpcional = (rotulo: string, maximo: number) =>
  z
    .number({ message: `${rotulo} inválido` })
    .int(`${rotulo} inválido`)
    .min(1, `${rotulo} deve ser maior que zero`)
    .max(maximo, `${rotulo} alto demais`)
    .nullable()

const linkSchema = z.object({
  eventoId: z.string().min(1),
  pedidoPublicado: z.boolean(),
  pedidoAbreEm: dataHoraOpcional("Data de abertura dos pedidos inválida"),
  pedidoFechaEm: dataHoraOpcional("Data de fechamento dos pedidos inválida"),
  pedidoMaxPecas: inteiroOpcional("Limite de peças por pedido", 1_000_000),
  reservaPublicada: z.boolean(),
  prazoReserva: dataHoraOpcional("Prazo para reservas inválido"),
  reservaMaxPecas: inteiroOpcional("Limite de peças por telefone", 1_000_000),
  reservaExpiraHoras: inteiroOpcional("Prazo de retirada em horas", 24 * 365),
  dataInicio: z.date({ message: "Informe a data de início" }),
  dataFim: z.string().optional(),
  status: z.enum(["PLANEJADO", "ATIVO", "ENCERRADO"]),
})

/**
 * Agenda e disponibilidade do evento: quando ele acontece, o status, e a
 * publicação, a janela e os limites de cada link. As peças são escolhidas na aba
 * "Peças" da edição do evento.
 */
export async function configurarLinkReserva(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("eventos.gerenciar")
  if (!acesso.ok) return acesso

  const texto = (campo: string) => ((formData.get(campo) as string) ?? "").trim()
  const numero = (campo: string) =>
    texto(campo) === "" ? null : Number(texto(campo))
  const parsed = linkSchema.safeParse({
    eventoId: formData.get("eventoId"),
    reservaPublicada: formData.get("reservaPublicada") === "on",
    prazoReserva: texto("prazoReserva"),
    reservaMaxPecas: numero("reservaMaxPecas"),
    reservaExpiraHoras: numero("reservaExpiraHoras"),
    dataInicio: parseDataLocal(texto("dataInicio")),
    dataFim: (formData.get("dataFim") as string) || undefined,
    status: formData.get("status"),
    pedidoPublicado: formData.get("pedidoPublicado") === "on",
    pedidoAbreEm: texto("pedidoAbreEm"),
    pedidoFechaEm: texto("pedidoFechaEm"),
    pedidoMaxPecas: numero("pedidoMaxPecas"),
  })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const { eventoId, dataFim, ...dados } = parsed.data
  if (
    dados.pedidoAbreEm &&
    dados.pedidoFechaEm &&
    dados.pedidoFechaEm <= dados.pedidoAbreEm
  ) {
    return {
      ok: false,
      message: "O fechamento dos pedidos precisa ser depois da abertura.",
    }
  }

  const fim = parseDataLocal(dataFim ?? "")
  if (fim && fim < dados.dataInicio) {
    return {
      ok: false,
      message: "A data de término não pode ser antes da de início.",
    }
  }

  await db.evento.update({
    where: { id: eventoId },
    data: { ...dados, dataFim: fim },
  })

  revalidatePath("/eventos")
  return { ok: true, message: "Configuração dos links salva." }
}

/**
 * Duplica um evento (estrutura, sem vendas/reservas), como pede o PRD. Os dois
 * links da cópia nascem fechados, como os de todo evento novo.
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
      reservaMaxPecas: origem.reservaMaxPecas,
      reservaExpiraHoras: origem.reservaExpiraHoras,
      status: "PLANEJADO",
    },
  })

  revalidatePath("/eventos")
  return { ok: true, message: "Evento duplicado." }
}
