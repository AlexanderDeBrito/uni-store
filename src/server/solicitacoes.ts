"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import { db } from "@/lib/db"
import { exigirNaAction } from "@/lib/auth"
import { enviarDepois, enviarEmail } from "@/lib/email"
import { ErroDeNegocio, mensagemDeFalha } from "@/lib/erros"
import { baixarEstoque, travarVariacoes } from "@/lib/estoque-preso"
import { formatarBRL, parseBRL } from "@/lib/money"
import { precoNaForma, soEmDinheiro } from "@/lib/preco"
import { parseDataLocal } from "@/lib/data"
import { consolidarParaProducao } from "@/lib/producao"
import { mudarStatus, travarSolicitacao } from "@/lib/solicitacoes"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { custoUnitarioVariacao } from "./custo"
import type { ActionState } from "./action-state"

/**
 * O que a equipe faz com o pedido do líder. Quem envia e altera o pedido é o
 * próprio líder, em ./pedido-lider.ts.
 *
 * Diferente da Reserva: aqui NÃO se mexe em `estoqueReservado`. O líder pede
 * antes de a peça existir; o estoque só baixa na entrega, com a venda.
 */

type Travada = Awaited<ReturnType<typeof travarSolicitacao>>
type Tx = Parameters<typeof travarSolicitacao>[0]

/** Trava, muda e envia o e-mail depois de gravar. */
async function mudar(
  acao: string,
  solicitacaoId: string,
  message: string,
  executar: (tx: Tx, solicitacao: Travada) => Promise<string | null>
): Promise<ActionState> {
  try {
    const emailId = await db.$transaction(async (tx) =>
      executar(tx, await travarSolicitacao(tx, solicitacaoId))
    )
    enviarDepois([emailId])
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, acao) }
  }
  revalidatePath("/solicitacoes")
  return { ok: true, message }
}

/**
 * Aprova o pedido; a partir daqui o líder não altera mais. `alteracoesVistas` é
 * o que a tela mostrava: se o líder mudou algo depois, é preciso conferir de novo.
 */
export async function aprovarSolicitacao(
  solicitacaoId: string,
  alteracoesVistas: number
): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  return mudar("aprovarSolicitacao", solicitacaoId, "Pedido aprovado.", (tx, s) => {
    if (s.alteracoesLider !== alteracoesVistas) {
      throw new ErroDeNegocio(
        "O líder alterou este pedido depois que você abriu a tela. Recarregue e confira antes de aprovar."
      )
    }
    return mudarStatus(tx, s, "APROVADA", {
      usuarioId: acesso.usuario.id,
      descricao: "Pedido aprovado",
    })
  })
}

export async function marcarPronta(solicitacaoId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  return mudar("marcarPronta", solicitacaoId, "Pedido pronto para retirada.", (tx, s) =>
    mudarStatus(tx, s, "PRONTA", {
      usuarioId: acesso.usuario.id,
      descricao: "Peças prontas para retirada",
    })
  )
}

const motivoSchema = z
  .string()
  .trim()
  .min(3, "Informe o motivo do cancelamento")
  .max(300, "Motivo longo demais")

export async function cancelarSolicitacao(
  solicitacaoId: string,
  motivo: string
): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = motivoSchema.safeParse(motivo)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  return mudar("cancelarSolicitacao", solicitacaoId, "Pedido cancelado.", (tx, s) =>
    mudarStatus(tx, s, "CANCELADA", {
      usuarioId: acesso.usuario.id,
      descricao: `Pedido cancelado: ${parsed.data}`,
      campos: { motivoCancelamento: parsed.data },
    })
  )
}

/**
 * Entrega sem venda no sistema, para quem controla o dinheiro por fora: o
 * estoque não muda. O caminho normal é `atenderSolicitacaoComVenda`.
 */
export async function encerrarSemVenda(solicitacaoId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  return mudar(
    "encerrarSemVenda",
    solicitacaoId,
    "Pedido entregue. O estoque não foi alterado.",
    async (tx, s) => {
      const emailId = await mudarStatus(tx, s, "ATENDIDA", {
        usuarioId: acesso.usuario.id,
        descricao: "Entregue sem registrar venda nem baixar o estoque",
      })
      await tx.$executeRaw`
        UPDATE "SolicitacaoItem" SET "quantidadeEntregue" = "quantidade"
        WHERE "solicitacaoId" = ${s.id}
      `
      return emailId
    }
  )
}

/** Envia de novo um e-mail do pedido. Não mexe no pedido. */
export async function reenviarEmail(emailId: string): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  try {
    const resultado = await enviarEmail(emailId)
    revalidatePath("/solicitacoes")
    switch (resultado) {
      case "ENVIADO":
        return { ok: true, message: "E-mail enviado." }
      case "EM_CURSO":
        return {
          ok: false,
          message: "Este e-mail está sendo enviado agora. Aguarde um minuto e confira.",
        }
      case "NAO_ACHADO":
        return { ok: false, message: "E-mail não encontrado." }
      case "FALHOU":
        return {
          ok: false,
          message: "O e-mail não saiu. O motivo aparece ao lado dele, no pedido.",
        }
    }
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "reenviarEmail") }
  }
}

export async function excluirSolicitacao(
  solicitacaoId: string
): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

  const { count } = await db.solicitacao.deleteMany({ where: { id: solicitacaoId } })
  if (count === 0) return { ok: false, message: "Solicitação não encontrada." }

  revalidatePath("/solicitacoes")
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
 * Transforma as solicitações APROVADAS de um evento em um pedido de produção.
 *
 * A consolidação é refeita aqui no servidor a partir do banco — o cliente manda
 * só os dados comerciais (preço, prazo, fornecedor). Assim uma solicitação que
 * foi aprovada entre a renderização da tela e o clique não fica de fora, e
 * ninguém consegue forjar quantidades pelo formulário. As recebidas e ainda não
 * aprovadas ficam para o próximo: o líder pode alterá-las.
 */
export async function gerarPedidoDeSolicitacoes(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.gerenciar")
  if (!acesso.ok) return acesso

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

  try {
    const { totalPecas, quantas, sobra } = await db.$transaction(async (tx) => {
      // Dois cliques: o segundo espera aqui e já não acha nada aprovado.
      const travadas = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Solicitacao"
        WHERE "eventoId" = ${dados.eventoId} AND "status" = 'APROVADA'
        ORDER BY "id" FOR UPDATE
      `
      if (travadas.length === 0) {
        throw new ErroDeNegocio(
          "Não há solicitações aprovadas neste evento para gerar pedido."
        )
      }
      const solicitacoes = await tx.solicitacao.findMany({
        where: { id: { in: travadas.map((t) => t.id) } },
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
      const { itens, naoProduziveis, totalPecas } =
        consolidarParaProducao(solicitacoes)
      if (itens.length === 0) {
        throw new ErroDeNegocio(
          "Nenhuma peça solicitada pode virar item de produção — os produtos não têm modelo cadastrado."
        )
      }

      const pedido = await tx.pedidoProducao.create({
        data: {
          identificacao: dados.identificacao,
          fornecedor: dados.fornecedor || null,
          eventoId: dados.eventoId,
          dataPedido: dados.dataPedido,
          dataPrevisaoEntrega: dados.dataPrevisaoEntrega,
          precoPorPeca: dados.precoPorPeca,
          precoVendaSugerido: dados.precoVendaSugerido,
          observacoes: dados.observacoes || null,
          criadoPorId: acesso.usuario.id,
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
      // Saem de "aprovada" para não entrarem num segundo pedido; o histórico
      // nominal fica preservado.
      const ids = solicitacoes.map((s) => s.id)
      await tx.solicitacao.updateMany({
        where: { id: { in: ids } },
        data: { status: "EM_PRODUCAO", pedidoProducaoId: pedido.id },
      })
      await tx.solicitacaoHistorico.createMany({
        data: ids.map((solicitacaoId) => ({
          solicitacaoId,
          autor: "EQUIPE" as const,
          usuarioId: acesso.usuario.id,
          descricao: `Incluída no pedido de produção "${dados.identificacao}"`,
          statusDe: "APROVADA" as const,
          statusPara: "EM_PRODUCAO" as const,
        })),
      })
      return {
        totalPecas,
        quantas: solicitacoes.length,
        sobra: naoProduziveis.reduce((acc, n) => acc + n.quantidade, 0),
      }
    })

    revalidatePath("/solicitacoes")
    revalidatePath("/pedidos")
    revalidatePath("/dashboard")
    return {
      ok: true,
      message:
        `Pedido criado com ${totalPecas} peça(s) de ${quantas} solicitação(ões).` +
        (sobra > 0
          ? ` ${sobra} peça(s) ficaram de fora por não terem modelo cadastrado.`
          : ""),
    }
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "gerarPedidoDeSolicitacoes") }
  }
}

const entregaSchema = z.object({
  itens: z
    .array(
      z.object({
        itemId: z.string().min(1),
        quantidade: z.number().int().nonnegative(),
      })
    )
    .min(1),
  pagamentos: z
    .array(
      z.object({
        forma: z.enum(["CARTAO", "PIX", "DINHEIRO"]),
        valor: z.number().int().positive(),
      })
    )
    .min(1, "Informe ao menos uma forma de pagamento"),
})

/**
 * Entrega a solicitação registrando a venda.
 *
 * Gera a venda com o pagamento eventualmente dividido e baixa o estoque pelo que
 * foi mesmo entregue. Como a solicitação não prende peça, só sai o que está
 * disponível: o que uma reserva segura continua dela.
 */
export async function atenderSolicitacaoComVenda(
  solicitacaoId: string,
  itens: { itemId: string; quantidade: number }[],
  pagamentos: { forma: "CARTAO" | "PIX" | "DINHEIRO"; valor: number }[]
): Promise<ActionState> {
  const acesso = await exigirNaAction("solicitacoes.entregar")
  if (!acesso.ok) return acesso

  const parsed = entregaSchema.safeParse({ itens, pagamentos })
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const usuarioId = acesso.usuario.id

  try {
    await liberarReservasVencidas()
    const emailId = await db.$transaction(
      async (tx) => {
        const solicitacao = await travarSolicitacao(tx, solicitacaoId)
        // Antes de tudo: a segunda entrega do mesmo pedido para aqui.
        const idDoEmail = await mudarStatus(tx, solicitacao, "ATENDIDA", {
          usuarioId,
          descricao: "Entregue, com venda registrada",
        })
        const pedidos = await tx.solicitacaoItem.findMany({
          where: { solicitacaoId },
          include: { variacao: { include: { produto: true } } },
        })

        // Uma linha por pessoa no pedido; na venda, uma por peça.
        const emDinheiro = soEmDinheiro(parsed.data.pagamentos)
        const porPeca = new Map<string, { quantidade: number; preco: number }>()
        for (const item of pedidos) {
          const informado = parsed.data.itens.find((i) => i.itemId === item.id)
          const entregue = Math.min(informado?.quantidade ?? 0, item.quantidade)
          await tx.solicitacaoItem.update({
            where: { id: item.id },
            data: { quantidadeEntregue: entregue },
          })
          if (entregue === 0) continue
          const peca = porPeca.get(item.variacaoId) ?? {
            quantidade: 0,
            preco: precoNaForma(item.variacao.produto, emDinheiro),
          }
          peca.quantidade += entregue
          porPeca.set(item.variacaoId, peca)
        }
        if (porPeca.size === 0) {
          throw new ErroDeNegocio(
            "Nenhuma peça para entregar. Cancele a solicitação."
          )
        }

        let total = 0
        for (const { quantidade, preco } of porPeca.values()) {
          total += quantidade * preco
        }
        const pago = parsed.data.pagamentos.reduce((acc, p) => acc + p.valor, 0)
        if (pago !== total) {
          throw new ErroDeNegocio(
            `A soma dos pagamentos (${formatarBRL(pago)}) não bate com o total (${formatarBRL(total)}).`
          )
        }

        // Forma predominante fica na venda para listagem/filtro; o detalhe vai em VendaPagamento.
        const predominante = parsed.data.pagamentos.reduce((a, b) =>
          b.valor > a.valor ? b : a
        )
        const venda = await tx.venda.create({
          data: {
            clienteNome: solicitacao.liderNome,
            congregacaoId: solicitacao.congregacaoId,
            liderNome: solicitacao.liderNome,
            eventoId: solicitacao.eventoId,
            formaPagamento: predominante.forma,
            total,
            observacoes: `Entrega da solicitação ${solicitacao.codigo}`,
            usuarioId,
          },
        })

        await travarVariacoes(tx, [...porPeca.keys()])
        let lucroTotal: number | null = 0
        for (const [variacaoId, { quantidade, preco }] of porPeca) {
          await baixarEstoque(tx, variacaoId, quantidade)
          const custo = await custoUnitarioVariacao(tx, variacaoId)
          await tx.vendaItem.create({
            data: {
              vendaId: venda.id,
              variacaoId,
              quantidade,
              precoUnitario: preco,
              custoUnitario: custo,
            },
          })
          await tx.movimentacaoEstoque.create({
            data: {
              variacaoId,
              tipo: "SAIDA",
              origem: "VENDA",
              quantidade,
              vendaId: venda.id,
              observacao: `Entrega da solicitação ${solicitacao.codigo}`,
              usuarioId,
            },
          })
          if (custo === null) lucroTotal = null
          else if (lucroTotal !== null) lucroTotal += (preco - custo) * quantidade
        }

        await tx.vendaPagamento.createMany({
          data: parsed.data.pagamentos.map((p) => ({ vendaId: venda.id, ...p })),
        })
        await tx.venda.update({ where: { id: venda.id }, data: { lucroTotal } })
        await tx.solicitacao.update({
          where: { id: solicitacaoId },
          data: { vendaId: venda.id },
        })
        return idDoEmail
      },
      // Pedido grande tem centenas de linhas.
      { timeout: 30_000 }
    )
    enviarDepois([emailId])
  } catch (e) {
    return { ok: false, message: mensagemDeFalha(e, "atenderSolicitacaoComVenda") }
  }

  revalidatePath("/solicitacoes")
  revalidatePath("/estoque")
  revalidatePath("/vendas")
  revalidatePath("/dashboard")
  return { ok: true, message: "Entrega registrada — venda criada e estoque baixado." }
}
