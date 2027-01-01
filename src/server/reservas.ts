"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { limparCpf, validarCpf } from "@/lib/cpf"
import {
  MUITOS_ENVIOS,
  mensagemPublica,
  podeEnviar,
} from "@/lib/envio-publico"
import { formatarDataHora } from "@/lib/data"
import { ErroDeNegocio, mensagemDeFalha } from "@/lib/erros"
import {
  descreverItem,
  liberarEstoque,
  segurarEstoque,
  travarVariacoes,
} from "@/lib/estoque-preso"
import { formatarBRL } from "@/lib/money"
import { precoNaForma, soEmDinheiro } from "@/lib/preco"
import {
  RESERVA_INDISPONIVEL,
  encerrarReserva,
  gerarCodigoReserva,
  normalizarTelefone,
  situacaoDaReserva,
  travarReservaAberta,
  validadeDaReserva,
} from "@/lib/reservas"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { custoUnitarioVariacao } from "./custo"
import type { ActionState } from "./action-state"

const HORA = 60 * 60 * 1000

const itemSchema = z.object({
  variacaoId: z.string().min(1),
  quantidade: z.number().int().positive().max(100_000, "Quantidade alta demais"),
})

const reservaSchema = z.object({
  eventoId: z.string().min(1),
  nome: z.string().trim().min(1, "Informe seu nome").max(120, "Nome longo demais"),
  telefone: z
    .string()
    .trim()
    .max(30, "Informe um telefone válido")
    .refine((v) => normalizarTelefone(v) !== "", "Informe o telefone com DDD"),
  cpf: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || validarCpf(v), "CPF inválido"),
  congregacaoId: z.string().optional(),
  formaPagamento: z.enum(["CARTAO", "PIX", "DINHEIRO"]).optional(),
  observacoes: z.string().trim().max(500, "Observação longa demais").optional(),
  itens: z.array(itemSchema).min(1, "Escolha pelo menos uma peça").max(100),
})

export type ReservaPayload = z.infer<typeof reservaSchema>
export type ReservaResult = ActionState & {
  /** O que ficou gravado, para a tela de confirmação. */
  reserva?: { codigo: string; total: number; validaAte: string }
}

function revalidarReservas() {
  revalidatePath("/reservas")
  revalidatePath("/estoque")
}

/** Cria reserva pelo link público (sem login) e já segura as peças. */
export async function criarReserva(payload: ReservaPayload): Promise<ReservaResult> {
  const parsed = reservaSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data

  const publicado = await db.evento.findFirst({
    where: { id: dados.eventoId, reservaPublicada: true },
    select: { id: true },
  })
  if (!publicado) return { ok: false, message: RESERVA_INDISPONIVEL.texto }
  if (!(await podeEnviar(publicado.id))) {
    return { ok: false, message: MUITOS_ENVIOS }
  }

  try {
    await liberarReservasVencidas()
    const reserva = await db.$transaction(async (tx) => {
      // As reservas de um evento entram em fila: sem isto, duas simultâneas do
      // mesmo telefone passariam juntas do limite.
      await tx.$queryRaw`
        SELECT "id" FROM "Evento" WHERE "id" = ${dados.eventoId} FOR NO KEY UPDATE
      `
      const evento = await tx.evento.findUnique({
        where: { id: dados.eventoId },
        include: { produtos: { select: { variacaoId: true } } },
      })
      const situacao = situacaoDaReserva(evento)
      if (!evento || !situacao.aberta) {
        throw new ErroDeNegocio(
          situacao.aberta ? RESERVA_INDISPONIVEL.texto : situacao.texto
        )
      }

      // Só valem as peças que o evento liberou; impede um id forjado de entrar.
      const liberadas = new Set(evento.produtos.map((p) => p.variacaoId))
      if (dados.itens.some((i) => !liberadas.has(i.variacaoId))) {
        throw new ErroDeNegocio("Há uma peça que não pertence a este evento.")
      }

      if (evento.reservaMaxPecas !== null) {
        const telefone = normalizarTelefone(dados.telefone)
        const abertas = await tx.reserva.findMany({
          where: { eventoId: evento.id, status: "RESERVADA" },
          select: { telefone: true, itens: { select: { quantidade: true } } },
        })
        const pecas = [
          ...dados.itens,
          ...abertas
            .filter((r) => normalizarTelefone(r.telefone) === telefone)
            .flatMap((r) => r.itens),
        ].reduce((acc, i) => acc + i.quantidade, 0)
        if (pecas > evento.reservaMaxPecas) {
          // Sem dizer quanto o telefone já tem: quem digita pode não ser o dono.
          throw new ErroDeNegocio(
            `O limite deste evento é de ${evento.reservaMaxPecas} peça(s) por telefone, somando as reservas em aberto.`
          )
        }
      }

      const reserva = await tx.reserva.create({
        data: {
          codigo: await gerarCodigoReserva(tx),
          nome: dados.nome,
          telefone: dados.telefone,
          cpf: dados.cpf ? limparCpf(dados.cpf) : null,
          congregacaoId: dados.congregacaoId || null,
          eventoId: evento.id,
          formaPagamento: dados.formaPagamento ?? null,
          observacoes: dados.observacoes || null,
          expiraEm:
            evento.reservaExpiraHoras === null
              ? null
              : new Date(Date.now() + evento.reservaExpiraHoras * HORA),
        },
      })

      let total = 0
      await travarVariacoes(tx, dados.itens.map((i) => i.variacaoId))
      for (const item of dados.itens) {
        const variacao = await tx.variacao.findUnique({
          where: { id: item.variacaoId },
          include: { produto: true },
        })
        if (!variacao) throw new ErroDeNegocio("Produto não encontrado.")

        await segurarEstoque(tx, item.variacaoId, item.quantidade)
        await tx.reservaItem.create({
          data: {
            reservaId: reserva.id,
            variacaoId: item.variacaoId,
            quantidade: item.quantidade,
            precoUnitario: variacao.produto.precoVenda,
            precoDinheiro: variacao.produto.precoDinheiro,
          },
        })
        total +=
          precoNaForma(variacao.produto, dados.formaPagamento === "DINHEIRO") *
          item.quantidade
      }

      return {
        codigo: reserva.codigo,
        total,
        validaAte: formatarDataHora(validadeDaReserva(reserva, evento).ate),
      }
    })

    revalidarReservas()
    return { ok: true, message: "Reserva registrada!", reserva }
  } catch (e) {
    return { ok: false, message: mensagemPublica(e, "criarReserva") }
  }
}

const edicaoSchema = z.array(
  z.object({
    itemId: z.string().min(1),
    quantidade: z.number().int().nonnegative().max(100_000),
  })
)

/**
 * Ajusta as quantidades da reserva (ex: reservou 10, vai levar 8).
 * Só é permitido enquanto a reserva estiver em aberto.
 */
export async function editarReserva(
  reservaId: string,
  itens: { itemId: string; quantidade: number }[]
): Promise<ActionState> {
  const acesso = await exigirNaAction("reservas.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = edicaoSchema.safeParse(itens)
  if (!parsed.success) return { ok: false, message: "Quantidade inválida." }

  try {
    await liberarReservasVencidas()
    await db.$transaction(async (tx) => {
      const reserva = await travarReservaAberta(tx, reservaId)
      await travarVariacoes(tx, reserva.itens.map((i) => i.variacaoId))

      for (const alteracao of parsed.data) {
        const item = reserva.itens.find((i) => i.id === alteracao.itemId)
        if (!item) continue

        const delta = alteracao.quantidade - item.quantidade
        if (delta > 0) await segurarEstoque(tx, item.variacaoId, delta)
        if (delta < 0) await liberarEstoque(tx, item.variacaoId, -delta)

        if (alteracao.quantidade === 0) {
          await tx.reservaItem.delete({ where: { id: item.id } })
        } else {
          await tx.reservaItem.update({
            where: { id: item.id },
            data: { quantidade: alteracao.quantidade },
          })
        }
      }

      const restantes = await tx.reservaItem.count({ where: { reservaId } })
      if (restantes === 0) {
        await tx.reserva.update({
          where: { id: reservaId },
          data: { status: "CANCELADA", encerradaEm: new Date() },
        })
      }
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "editarReserva") }
  }

  revalidarReservas()
  return { ok: true, message: "Reserva atualizada." }
}

const pagamentoSchema = z
  .array(
    z.object({
      forma: z.enum(["CARTAO", "PIX", "DINHEIRO"]),
      valor: z.number().int().positive(),
    })
  )
  .min(1, "Informe ao menos uma forma de pagamento")

/**
 * Confirma a retirada: baixa o estoque de verdade, gera a venda (com o
 * pagamento eventualmente dividido) e libera a reserva.
 */
export async function confirmarRetirada(
  reservaId: string,
  pagamentos: { forma: "CARTAO" | "PIX" | "DINHEIRO"; valor: number }[]
): Promise<ActionState> {
  const acesso = await exigirNaAction("reservas.operar")
  if (!acesso.ok) return acesso

  const parsed = pagamentoSchema.safeParse(pagamentos)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }

  try {
    await liberarReservasVencidas()
    await db.$transaction(async (tx) => {
      const reserva = await travarReservaAberta(tx, reservaId)
      if (reserva.itens.length === 0) {
        throw new ErroDeNegocio("A reserva não tem itens.")
      }

      const emDinheiro = soEmDinheiro(parsed.data)
      const precoDe = (i: (typeof reserva.itens)[number]) =>
        precoNaForma(
          { precoVenda: i.precoUnitario, precoDinheiro: i.precoDinheiro },
          emDinheiro
        )
      const total = reserva.itens.reduce(
        (acc, i) => acc + precoDe(i) * i.quantidade,
        0
      )
      const somaPagamentos = parsed.data.reduce((acc, p) => acc + p.valor, 0)
      if (somaPagamentos !== total) {
        throw new ErroDeNegocio(
          `A soma dos pagamentos (${formatarBRL(somaPagamentos)}) não bate com o total da reserva (${formatarBRL(total)}).`
        )
      }

      // Forma predominante fica na venda para listagem/filtro; o detalhe vai em VendaPagamento.
      const predominante = [...parsed.data].sort((a, b) => b.valor - a.valor)[0]

      const venda = await tx.venda.create({
        data: {
          clienteNome: reserva.nome,
          congregacaoId: reserva.congregacaoId,
          eventoId: reserva.eventoId,
          formaPagamento: predominante.forma,
          total,
          observacoes: `Retirada da reserva ${reserva.codigo}`,
          usuarioId: acesso.usuario.id,
        },
      })

      await travarVariacoes(tx, reserva.itens.map((i) => i.variacaoId))
      let lucroTotal: number | null = 0
      for (const item of reserva.itens) {
        // Sai do estoque físico e deixa de ocupar a reserva.
        const baixa = await tx.variacao.updateMany({
          where: { id: item.variacaoId, estoqueAtual: { gte: item.quantidade } },
          data: {
            estoqueAtual: { decrement: item.quantidade },
            estoqueReservado: { decrement: item.quantidade },
          },
        })
        if (baixa.count === 0) {
          throw new ErroDeNegocio(
            `Estoque insuficiente de ${descreverItem(item.variacao)}.`
          )
        }

        const custo = await custoUnitarioVariacao(tx, item.variacaoId)
        await tx.vendaItem.create({
          data: {
            vendaId: venda.id,
            variacaoId: item.variacaoId,
            quantidade: item.quantidade,
            precoUnitario: precoDe(item),
            custoUnitario: custo,
          },
        })
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId: item.variacaoId,
            tipo: "SAIDA",
            origem: "VENDA_RESERVA",
            quantidade: item.quantidade,
            vendaId: venda.id,
            observacao: `Retirada da reserva ${reserva.codigo}`,
            usuarioId: acesso.usuario.id,
          },
        })

        if (custo === null) lucroTotal = null
        else if (lucroTotal !== null) {
          lucroTotal += (precoDe(item) - custo) * item.quantidade
        }
      }

      await tx.vendaPagamento.createMany({
        data: parsed.data.map((p) => ({
          vendaId: venda.id,
          forma: p.forma,
          valor: p.valor,
        })),
      })
      await tx.venda.update({ where: { id: venda.id }, data: { lucroTotal } })
      await tx.reserva.update({
        where: { id: reservaId },
        data: { status: "RETIRADA", dataRetirada: new Date(), vendaId: venda.id },
      })
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "confirmarRetirada") }
  }

  revalidarReservas()
  revalidatePath("/vendas")
  revalidatePath("/dashboard")
  return { ok: true, message: "Retirada confirmada — venda registrada." }
}

/** Encerra a reserva em aberto sem venda e devolve as peças ao disponível. */
async function encerrar(
  acao: string,
  reservaId: string,
  status: "CANCELADA" | "INADIMPLENTE",
  message: string
): Promise<ActionState> {
  try {
    await liberarReservasVencidas()
    await db.$transaction(async (tx) => {
      await travarReservaAberta(tx, reservaId)
      await encerrarReserva(tx, reservaId, status)
    })
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, acao) }
  }
  revalidarReservas()
  return { ok: true, message }
}

/** Não veio buscar. No banco o status segue INADIMPLENTE; na tela, "Não retirada". */
export async function marcarInadimplente(
  reservaId: string
): Promise<ActionState> {
  const acesso = await exigirNaAction("reservas.operar")
  if (!acesso.ok) return acesso

  return encerrar(
    "marcarInadimplente",
    reservaId,
    "INADIMPLENTE",
    "Reserva marcada como não retirada. As peças voltaram ao estoque livre."
  )
}

export async function cancelarReserva(reservaId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("reservas.gerenciar")
  if (!acesso.ok) return acesso

  return encerrar(
    "cancelarReserva",
    reservaId,
    "CANCELADA",
    "Reserva cancelada. As peças voltaram ao estoque livre."
  )
}
