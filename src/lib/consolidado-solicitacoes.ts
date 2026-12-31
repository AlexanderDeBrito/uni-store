import { Prisma, type StatusSolicitacao } from "@prisma/client"
import { TAMANHOS } from "@/lib/constantes"
import { db } from "@/lib/db"
import { consolidarParaProducao } from "@/lib/producao"

/**
 * Pedidos dos líderes somados por modelo, cor e tamanho, para montar o pedido à
 * fábrica. Cada estado tem a sua coluna; cancelado não entra em nenhuma.
 */

export const COLUNAS_DO_CONSOLIDADO = [
  { chave: "aProduzir", rotulo: "A produzir" },
  { chave: "recebido", rotulo: "Recebido, sem aprovar" },
  { chave: "emProducao", rotulo: "Em produção" },
  { chave: "pronto", rotulo: "Pronto" },
  { chave: "entregue", rotulo: "Entregue" },
] as const

type Coluna = (typeof COLUNAS_DO_CONSOLIDADO)[number]["chave"]
export type Quantidades = Record<Coluna, number>

const COLUNA_DO_STATUS: Record<
  Exclude<StatusSolicitacao, "CANCELADA">,
  Coluna
> = {
  APROVADA: "aProduzir",
  ABERTA: "recebido",
  EM_PRODUCAO: "emProducao",
  PRONTA: "pronto",
  ATENDIDA: "entregue",
}

export type ModeloConsolidado = {
  chave: string
  nome: string
  /** Produto sem modelo não vira item de pedido de produção. */
  semModelo: boolean
  linhas: { cor: string; tamanho: string; quantidades: Quantidades }[]
  total: Quantidades
}

export type Consolidado = { modelos: ModeloConsolidado[]; total: Quantidades }

const zero = (): Quantidades => ({
  aProduzir: 0,
  recebido: 0,
  emProducao: 0,
  pronto: 0,
  entregue: 0,
})

/** Tamanho conhecido na ordem da grade; o resto depois, em ordem alfabética. */
function compararTamanho(a: string, b: string): number {
  const posicao = (t: string) => {
    const i = (TAMANHOS as readonly string[]).indexOf(t)
    return i < 0 ? TAMANHOS.length : i
  }
  return posicao(a) - posicao(b) || a.localeCompare(b, "pt-BR", { numeric: true })
}

export async function consultarConsolidado(filtros: {
  eventoId: string
  setorId?: string
  congregacaoId?: string
}): Promise<Consolidado> {
  const { eventoId, setorId, congregacaoId } = filtros
  // Entregue conta o que saiu de verdade, que pode ser menos que o pedido.
  const somas = await db.$queryRaw<
    {
      variacaoId: string
      status: Exclude<StatusSolicitacao, "CANCELADA">
      quantidade: number
    }[]
  >`
    SELECT i."variacaoId", s."status"::text AS "status",
      SUM(CASE WHEN s."status" = 'ATENDIDA'
        THEN COALESCE(i."quantidadeEntregue", i."quantidade")
        ELSE i."quantidade" END)::int AS "quantidade"
    FROM "SolicitacaoItem" i
    JOIN "Solicitacao" s ON s."id" = i."solicitacaoId"
    JOIN "Congregacao" c ON c."id" = s."congregacaoId"
    WHERE s."eventoId" = ${eventoId} AND s."status" <> 'CANCELADA'
      ${setorId ? Prisma.sql`AND c."setorId" = ${setorId}` : Prisma.empty}
      ${congregacaoId ? Prisma.sql`AND c."id" = ${congregacaoId}` : Prisma.empty}
    GROUP BY i."variacaoId", s."status"
  `
  const variacoes = await db.variacao.findMany({
    where: { id: { in: somas.map((s) => s.variacaoId) } },
    select: {
      id: true,
      cor: true,
      tamanho: true,
      produto: {
        select: { id: true, nome: true, modelo: { select: { id: true, nome: true } } },
      },
    },
  })
  const porId = new Map(variacoes.map((v) => [v.id, v]))

  const modelos = new Map<string, ModeloConsolidado>()
  const total = zero()
  for (const { variacaoId, status, quantidade } of somas) {
    const variacao = porId.get(variacaoId)
    if (!variacao || quantidade === 0) continue
    const { cor, tamanho, produto } = variacao
    // Dois produtos do mesmo modelo são a mesma peça para a fábrica.
    const { id: chave, nome } = produto.modelo ?? produto
    const modelo = modelos.get(chave) ?? {
      chave,
      nome,
      semModelo: !produto.modelo,
      linhas: [],
      total: zero(),
    }
    modelos.set(chave, modelo)
    let linha = modelo.linhas.find((l) => l.cor === cor && l.tamanho === tamanho)
    if (!linha) {
      linha = { cor, tamanho, quantidades: zero() }
      modelo.linhas.push(linha)
    }
    const coluna = COLUNA_DO_STATUS[status]
    linha.quantidades[coluna] += quantidade
    modelo.total[coluna] += quantidade
    total[coluna] += quantidade
  }

  for (const { linhas } of modelos.values()) {
    linhas.sort(
      (a, b) =>
        a.cor.localeCompare(b.cor, "pt-BR") || compararTamanho(a.tamanho, b.tamanho)
    )
  }
  return {
    modelos: [...modelos.values()].sort((a, b) =>
      a.nome.localeCompare(b.nome, "pt-BR")
    ),
    total,
  }
}

/** O que "Gerar pedido de produção" vai levar: todas as aprovadas da campanha. */
export async function previaDoPedido(eventoId: string) {
  const aprovadas = await db.solicitacao.findMany({
    where: { eventoId, status: "APROVADA" },
    select: {
      itens: {
        select: {
          variacaoId: true,
          quantidade: true,
          variacao: {
            select: {
              cor: true,
              tamanho: true,
              produto: { select: { nome: true, modeloId: true, precoVenda: true } },
            },
          },
        },
      },
    },
  })
  return consolidarParaProducao(aprovadas)
}

/**
 * Célula segura para colar em planilha: texto que começa como fórmula ganha um
 * apóstrofo, e quebra de linha ou tabulação não cria célula nova.
 */
export function celulaDeTexto(valor: string): string {
  const limpo = valor.replace(/\s+/g, " ").trim()
  return /^[=+\-@]/.test(limpo) ? `'${limpo}` : limpo
}

/** A tabela em texto separado por tabulação, que a planilha abre em colunas. */
export function consolidadoEmTexto({ modelos, total }: Consolidado): string {
  const numeros = (q: Quantidades) =>
    COLUNAS_DO_CONSOLIDADO.map((c) => String(q[c.chave]))
  return [
    ["Modelo", "Cor", "Tamanho", ...COLUNAS_DO_CONSOLIDADO.map((c) => c.rotulo)],
    // Sem subtotal por modelo: somar a coluna na planilha contaria em dobro.
    ...modelos.flatMap((m) =>
      m.linhas.map((l) => [
        ...[m.nome, l.cor, l.tamanho].map(celulaDeTexto),
        ...numeros(l.quantidades),
      ])
    ),
    ["Total geral", "", "", ...numeros(total)],
  ]
    .map((linha) => linha.join("\t"))
    .join("\n")
}
