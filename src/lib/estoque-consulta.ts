import type { PapelUsuario, Prisma } from "@prisma/client"
import {
  ORIGENS_MOVIMENTACAO,
  TIPOS_MOVIMENTACAO,
} from "@/lib/constantes"
import { formatarDataHora, horaDeBrasilia } from "@/lib/data"
import { db } from "@/lib/db"
import { descreverItem } from "@/lib/estoque-preso"
import { pode } from "@/lib/permissoes"
import { descreverVariacao } from "@/lib/produto"

/** Quem está segurando peças: uma reserva ou a solicitação de um líder. */
export type PecasPresas = {
  codigo: string
  tipo: "Reserva" | "Solicitação"
  evento: string
  quantidade: number
  /** Até quando segura, em texto. */
  validade: string
}

export type LinhaDeEstoque = {
  id: string
  produto: string
  variacao: string
  entradas: number
  saidas: number
  saldo: number
  reservado: number
  /** Sempre saldo − reservado. */
  disponivel: number
  presas: PecasPresas[]
}

/** O evento segura as peças até o fim do último dia dele. */
function validadeDoEvento(evento: { dataInicio: Date; dataFim: Date | null }) {
  const dia = (evento.dataFim ?? evento.dataInicio).toLocaleDateString("pt-BR")
  return `até o fim do evento (${dia})`
}

/**
 * Saldo de cada variação e de onde vem o reservado. Não lê custo nenhum, e quem
 * reservou aparece só pelo código.
 */
export async function consultarEstoque(filtros: {
  produtoId?: string
  busca?: string
}): Promise<LinhaDeEstoque[]> {
  const variacoes = await db.variacao.findMany({
    where: {
      produtoId: filtros.produtoId || undefined,
      ...(filtros.busca && {
        produto: { nome: { contains: filtros.busca, mode: "insensitive" } },
      }),
    },
    select: {
      id: true,
      cor: true,
      tamanho: true,
      estoqueAtual: true,
      estoqueReservado: true,
      produto: { select: { nome: true } },
    },
    orderBy: [{ produto: { nome: "asc" } }, { cor: "asc" }, { tamanho: "asc" }],
  })
  const ids = variacoes.map((v) => v.id)
  const comReserva = variacoes
    .filter((v) => v.estoqueReservado > 0)
    .map((v) => v.id)

  const evento = { select: { nome: true, dataInicio: true, dataFim: true } }
  const [movimentos, reservados, solicitados] = await Promise.all([
    db.movimentacaoEstoque.groupBy({
      by: ["variacaoId", "tipo"],
      where: { variacaoId: { in: ids } },
      _sum: { quantidade: true },
    }),
    db.reservaItem.findMany({
      where: { variacaoId: { in: comReserva }, reserva: { status: "RESERVADA" } },
      select: {
        variacaoId: true,
        quantidade: true,
        reserva: { select: { codigo: true, evento } },
      },
      orderBy: { reserva: { dataReserva: "asc" } },
    }),
    // Os mesmos status que seguram estoque em src/server/solicitacoes.ts.
    db.solicitacaoItem.findMany({
      where: {
        variacaoId: { in: comReserva },
        solicitacao: { status: { in: ["ABERTA", "EM_PRODUCAO"] } },
      },
      select: {
        variacaoId: true,
        quantidade: true,
        solicitacao: { select: { codigo: true, status: true, evento } },
      },
      orderBy: { solicitacao: { criadoEm: "asc" } },
    }),
  ])

  const presas = new Map<string, Map<string, PecasPresas>>()
  function prender(variacaoId: string, dados: PecasPresas) {
    const daVariacao = presas.get(variacaoId) ?? new Map<string, PecasPresas>()
    presas.set(variacaoId, daVariacao)
    // A solicitação tem uma linha por pessoa: aqui vira uma só.
    const atual = daVariacao.get(dados.codigo)
    if (atual) atual.quantidade += dados.quantidade
    else daVariacao.set(dados.codigo, dados)
  }
  for (const { variacaoId, quantidade, reserva } of reservados) {
    prender(variacaoId, {
      codigo: reserva.codigo,
      tipo: "Reserva",
      evento: reserva.evento.nome,
      quantidade,
      validade: validadeDoEvento(reserva.evento),
    })
  }
  for (const { variacaoId, quantidade, solicitacao } of solicitados) {
    prender(variacaoId, {
      codigo: solicitacao.codigo,
      tipo: "Solicitação",
      evento: solicitacao.evento.nome,
      quantidade,
      validade:
        solicitacao.status === "EM_PRODUCAO"
          ? "até a entrega (em produção, não vence sozinha)"
          : validadeDoEvento(solicitacao.evento),
    })
  }

  const somas = new Map<string, { entradas: number; saidas: number }>()
  for (const m of movimentos) {
    const soma = somas.get(m.variacaoId) ?? { entradas: 0, saidas: 0 }
    soma[TIPOS_MOVIMENTACAO[m.tipo].entrada ? "entradas" : "saidas"] +=
      m._sum.quantidade ?? 0
    somas.set(m.variacaoId, soma)
  }

  return variacoes.map((v) => ({
    id: v.id,
    produto: v.produto.nome,
    variacao: descreverVariacao(v),
    ...(somas.get(v.id) ?? { entradas: 0, saidas: 0 }),
    saldo: v.estoqueAtual,
    reservado: v.estoqueReservado,
    disponivel: v.estoqueAtual - v.estoqueReservado,
    presas: [...(presas.get(v.id)?.values() ?? [])],
  }))
}

export const MOVIMENTACOES_POR_PAGINA = 50

export type FiltrosDeMovimentacao = Partial<
  Record<
    "de" | "ate" | "tipo" | "origem" | "produto" | "pagina",
    string | string[]
  >
>

export type LinhaDeMovimentacao = {
  id: string
  data: string
  descricao: string
  tipo: keyof typeof TIPOS_MOVIMENTACAO
  origem: string
  quantidade: number
  observacao: string | null
  /** Só vai para quem pode ver custo. */
  custoUnitario?: number | null
  /** Quem registrou. Só vai para o ADMIN. */
  responsavel?: string | null
  /** Pedido e contagem que deram origem. Só vai para quem vê a produção. */
  pedido?: { id: string; nome: string; recebidoEm: string | null } | null
}

const texto = (v: string | string[] | undefined) =>
  typeof v === "string" ? v.trim() : ""

function chaveDe<T extends object>(mapa: T, valor: string): keyof T | undefined {
  return Object.hasOwn(mapa, valor) ? (valor as keyof T) : undefined
}

/**
 * Entradas antigas com data informada foram gravadas à meia-noite do servidor
 * (UTC): são um dia, não um instante, e em Brasília apareceriam na véspera.
 */
function dataDaMovimentacao(data: Date): string {
  return data.toISOString().endsWith("T00:00:00.000Z")
    ? data.toLocaleDateString("pt-BR", { timeZone: "UTC" })
    : formatarDataHora(data)
}

/** Uma página do histórico; o filtro e a conta são do banco inteiro. */
export async function consultarMovimentacoes(
  papel: PapelUsuario,
  filtros: FiltrosDeMovimentacao
) {
  const veCusto = pode(papel, "lucro.ver")
  const veResponsavel = pode(papel, "usuarios.gerenciar")
  const vePedido = pode(papel, "producao.ver")

  // O filtro de produto aceita o produto inteiro ou uma variação dele.
  const produto = texto(filtros.produto)
  const where: Prisma.MovimentacaoEstoqueWhereInput = {
    data: {
      gte: horaDeBrasilia(texto(filtros.de), "00:00:00") ?? undefined,
      lte: horaDeBrasilia(texto(filtros.ate), "23:59:59.999") ?? undefined,
    },
    tipo: chaveDe(TIPOS_MOVIMENTACAO, texto(filtros.tipo)),
    origem: chaveDe(ORIGENS_MOVIMENTACAO, texto(filtros.origem)),
    ...(produto && {
      OR: [{ variacaoId: produto }, { variacao: { produtoId: produto } }],
    }),
  }

  const quantidade = await db.movimentacaoEstoque.count({ where })
  const paginas = Math.max(1, Math.ceil(quantidade / MOVIMENTACOES_POR_PAGINA))
  const pedida = Math.trunc(Number(texto(filtros.pagina))) || 1
  const pagina = Math.min(Math.max(1, pedida), paginas)

  const movimentacoes = await db.movimentacaoEstoque.findMany({
    where,
    include: {
      variacao: {
        select: {
          cor: true,
          tamanho: true,
          produto: { select: { nome: true } },
        },
      },
      usuario: { select: { nome: true } },
      pedido: { select: { id: true, identificacao: true } },
      recebimento: { select: { criadoEm: true } },
    },
    orderBy: [{ data: "desc" }, { criadoEm: "desc" }, { id: "desc" }],
    skip: (pagina - 1) * MOVIMENTACOES_POR_PAGINA,
    take: MOVIMENTACOES_POR_PAGINA,
  })

  const linhas = movimentacoes.map(
    (m): LinhaDeMovimentacao => ({
      id: m.id,
      data: dataDaMovimentacao(m.data),
      descricao: descreverItem(m.variacao),
      tipo: m.tipo,
      origem: ORIGENS_MOVIMENTACAO[m.origem],
      quantidade: m.quantidade,
      observacao: m.observacao,
      ...(veCusto && { custoUnitario: m.custoUnitario }),
      ...(veResponsavel && { responsavel: m.usuario?.nome ?? null }),
      ...(vePedido && {
        pedido: m.pedido && {
          id: m.pedido.id,
          nome: m.pedido.identificacao,
          recebidoEm: m.recebimento && formatarDataHora(m.recebimento.criadoEm),
        },
      }),
    })
  )
  return { linhas, quantidade, pagina, paginas, veCusto, veResponsavel }
}
