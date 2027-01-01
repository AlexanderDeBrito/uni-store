import type {
  FormaPagamento,
  PapelUsuario,
  Prisma,
  StatusEmail,
  StatusSolicitacao,
} from "@prisma/client"
import { labelFormaPagamento } from "@/lib/constantes"
import { formatarDataHora, horaDeBrasilia } from "@/lib/data"
import { db } from "@/lib/db"
import { formatarBRL } from "@/lib/money"
import { pode } from "@/lib/permissoes"
import { descreverVariacao } from "@/lib/produto"
import { ORDEM_DOS_STATUS } from "@/lib/solicitacao-status"

export const SOLICITACOES_POR_PAGINA = 50

/** Valor do filtro "responsável" para os pedidos antigos, de link anônimo. */
export const SEM_CONTA = "sem-conta"

export type FiltrosDeSolicitacao = Partial<
  Record<
    | "q"
    | "evento"
    | "setor"
    | "congregacao"
    | "status"
    | "de"
    | "ate"
    | "responsavel"
    | "pagina",
    string | string[]
  >
>

export type SolicitacaoView = {
  id: string
  codigo: string
  status: StatusSolicitacao
  evento: string
  congregacao: string
  setor: string
  liderNome: string
  liderTelefone: string | null
  /** Conta Google de quem enviou; vazio nas antigas, de link anônimo. */
  solicitante: { nome: string; email: string } | null
  /** O que o líder disse que faria; o que aconteceu está em `pagamento`. */
  pagamentoPretendido: string | null
  pagamento: string
  alteracoesLider: number
  /** Em que pedido de fábrica entrou. O nome só vai para quem vê a produção. */
  producao: string | null
  venda: { texto: string; editarEm: string | null } | null
  historico: { id: string; quando: string; quem: string; descricao: string }[]
  emails: {
    id: string
    assunto: string
    destinatario: string
    status: StatusEmail
    tentativas: number
    erro: string | null
    quando: string
  }[]
  observacoes: string | null
  criadoEm: string
  totalPecas: number
  totalPessoas: number
  valor: number
  pessoas: {
    id: string
    nome: string
    peca: string
    quantidade: number
    precoVenda: number
    precoDinheiro: number | null
  }[]
}

const texto = (v: string | string[] | undefined) =>
  typeof v === "string" ? v.trim() : ""

/** "Pix", ou "Pix R$ 50,00 + Dinheiro R$ 40,00" quando dividido. */
export function descreverPagamentos(
  pagamentos: { forma: FormaPagamento; valor: number }[]
): string {
  if (pagamentos.length === 1) return labelFormaPagamento(pagamentos[0].forma)
  return pagamentos
    .map((p) => `${labelFormaPagamento(p.forma)} ${formatarBRL(p.valor)}`)
    .join(" + ")
}

async function montarFiltro(
  filtros: FiltrosDeSolicitacao
): Promise<Prisma.SolicitacaoWhereInput> {
  const busca = texto(filtros.q)
  const eventoId = texto(filtros.evento)
  const setorId = texto(filtros.setor)
  const congregacaoId = texto(filtros.congregacao)
  const status = ORDEM_DOS_STATUS.find((s) => s === texto(filtros.status))
  const contem = { contains: busca, mode: "insensitive" as const }

  return {
    criadoEm: {
      gte: horaDeBrasilia(texto(filtros.de), "00:00:00") ?? undefined,
      lte: horaDeBrasilia(texto(filtros.ate), "23:59:59.999") ?? undefined,
    },
    status,
    ...(eventoId && { eventoId }),
    ...(congregacaoId && { congregacaoId }),
    ...(setorId && { congregacao: { setorId } }),
    ...(await doResponsavel(texto(filtros.responsavel))),
    ...(busca && {
      OR: [
        { codigo: contem },
        { liderNome: contem },
        { solicitanteNome: contem },
        { solicitanteEmail: contem },
        { congregacao: { nome: contem } },
      ],
    }),
  }
}

/**
 * Quem enviou é a conta Google. Na URL vai o id de um pedido dela, para o e-mail
 * e o identificador da conta não ficarem em histórico nem em log.
 */
async function doResponsavel(
  valor: string
): Promise<Prisma.SolicitacaoWhereInput> {
  if (!valor) return {}
  if (valor === SEM_CONTA) return { googleSub: null }
  const pedido = await db.solicitacao.findUnique({
    where: { id: valor },
    select: { googleSub: true },
  })
  return pedido?.googleSub ? { googleSub: pedido.googleSub } : { id: { in: [] } }
}

/** O que aparece nos seletores da tela. */
export async function opcoesDeFiltro() {
  const [eventos, setores, congregacoes, contas, semConta] = await Promise.all([
    db.evento.findMany({
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
    db.setor.findMany({
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
    db.congregacao.findMany({
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, setorId: true },
    }),
    // O pedido mais antigo de cada conta: o valor do filtro não muda com o tempo.
    db.solicitacao.findMany({
      where: { googleSub: { not: null } },
      distinct: ["googleSub"],
      orderBy: [{ criadoEm: "asc" }, { id: "asc" }],
      select: { id: true, solicitanteNome: true, solicitanteEmail: true },
    }),
    db.solicitacao.findFirst({
      where: { googleSub: null },
      select: { id: true },
    }),
  ])
  const responsaveis = contas
    .map((c) => ({
      id: c.id,
      nome: [c.solicitanteNome, c.solicitanteEmail].filter(Boolean).join(" · "),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
  if (semConta) {
    responsaveis.push({ id: SEM_CONTA, nome: "Pedidos antigos, sem identificação" })
  }
  return { eventos, setores, congregacoes, responsaveis }
}

/**
 * Uma página da lista e os números do filtro INTEIRO, contados pelo banco. O que
 * o papel não pode ver (quem da equipe fez, pedido de fábrica) não sai daqui.
 */
export async function consultarSolicitacoes(
  papel: PapelUsuario,
  filtros: FiltrosDeSolicitacao
) {
  // Nome de quem da equipe fez cada coisa: só para o administrador.
  const veEquipe = pode(papel, "usuarios.gerenciar")
  const veProducao = pode(papel, "producao.ver")
  const editaVenda = pode(papel, "vendas.editar")

  const where = await montarFiltro(filtros)
  const valendo = { AND: [where, { status: { not: "CANCELADA" as const } }] }
  const [quantidade, pedidos, nomes, aProduzir] = await Promise.all([
    db.solicitacao.count({ where }),
    db.solicitacao.count({ where: valendo }),
    db.solicitacaoItem.groupBy({
      by: ["solicitacaoId", "pessoaNome"],
      where: { solicitacao: valendo },
    }),
    db.solicitacaoItem.aggregate({
      where: { solicitacao: { AND: [where, { status: "APROVADA" }] } },
      _sum: { quantidade: true },
    }),
  ])
  const paginas = Math.max(1, Math.ceil(quantidade / SOLICITACOES_POR_PAGINA))
  const pedida = Math.trunc(Number(texto(filtros.pagina))) || 1
  const pagina = Math.min(Math.max(1, pedida), paginas)

  const solicitacoes = await db.solicitacao.findMany({
    where,
    include: {
      evento: { select: { nome: true } },
      congregacao: { select: { nome: true, setor: { select: { nome: true } } } },
      itens: {
        include: { variacao: { include: { produto: true } } },
        orderBy: { pessoaNome: "asc" },
      },
      historico: {
        include: { usuario: { select: { nome: true } } },
        orderBy: { criadoEm: "asc" },
      },
      emails: { orderBy: { criadoEm: "asc" } },
      pedidoProducao: { select: { identificacao: true } },
      venda: {
        select: {
          id: true,
          data: true,
          total: true,
          pagamentos: { orderBy: { valor: "desc" } },
        },
      },
    },
    orderBy: [{ criadoEm: "desc" }, { id: "desc" }],
    skip: (pagina - 1) * SOLICITACOES_POR_PAGINA,
    take: SOLICITACOES_POR_PAGINA,
  })

  const linhas = solicitacoes.map(
    (s): SolicitacaoView => ({
      id: s.id,
      codigo: s.codigo,
      status: s.status,
      evento: s.evento.nome,
      congregacao: s.congregacao.nome,
      setor: s.congregacao.setor.nome,
      liderNome: s.liderNome,
      liderTelefone: s.liderTelefone,
      observacoes: s.observacoes,
      criadoEm: formatarDataHora(s.criadoEm),
      solicitante: s.solicitanteEmail
        ? { nome: s.solicitanteNome ?? s.liderNome, email: s.solicitanteEmail }
        : null,
      pagamentoPretendido:
        s.formaPagamento && labelFormaPagamento(s.formaPagamento),
      pagamento: descreverPagamento(s.status, s.venda),
      alteracoesLider: s.alteracoesLider,
      producao:
        s.pedidoProducao &&
        (veProducao ? s.pedidoProducao.identificacao : "Incluído na produção"),
      venda: s.venda && {
        texto: `${formatarBRL(s.venda.total)} em ${formatarDataHora(s.venda.data)}`,
        editarEm: editaVenda ? `/vendas/${s.venda.id}/editar` : null,
      },
      historico: s.historico.map((h) => ({
        id: h.id,
        quando: formatarDataHora(h.criadoEm),
        quem:
          h.autor === "LIDER"
            ? "Líder"
            : h.autor === "SISTEMA"
              ? "Sistema"
              : ((veEquipe && h.usuario?.nome) || "Equipe"),
        descricao: h.descricao,
      })),
      emails: s.emails.map((e) => ({
        id: e.id,
        assunto: e.assunto,
        destinatario: e.destinatario,
        status: e.status,
        tentativas: e.tentativas,
        erro: e.ultimoErro,
        quando: formatarDataHora(e.enviadoEm ?? e.ultimaTentativaEm ?? e.criadoEm),
      })),
      totalPecas: s.itens.reduce((acc, i) => acc + i.quantidade, 0),
      totalPessoas: contarPessoas(
        s.itens.map((i) => ({ solicitacaoId: s.id, pessoaNome: i.pessoaNome }))
      ),
      // O preço que o líder viu; nas antigas, sem retrato, o de hoje.
      valor: s.itens.reduce(
        (acc, i) =>
          acc + i.quantidade * (i.precoUnitario ?? i.variacao.produto.precoVenda),
        0
      ),
      pessoas: s.itens.map((i) => ({
        id: i.id,
        nome: i.pessoaNome,
        peca: `${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`,
        quantidade: i.quantidade,
        precoVenda: i.variacao.produto.precoVenda,
        precoDinheiro: i.variacao.produto.precoDinheiro,
      })),
    })
  )

  return {
    linhas,
    quantidade,
    pagina,
    paginas,
    /** Do filtro inteiro, sem os cancelados. */
    resumo: {
      pedidos,
      pessoas: contarPessoas(nomes),
      aProduzir: aProduzir._sum.quantidade ?? 0,
    },
  }
}

/** Uma pessoa que pede duas peças ocupa duas linhas, mas é uma pessoa só. */
function contarPessoas(
  linhas: { solicitacaoId: string; pessoaNome: string }[]
): number {
  return new Set(
    linhas.map((l) => `${l.solicitacaoId}|${l.pessoaNome.trim().toLowerCase()}`)
  ).size
}

function descreverPagamento(
  status: StatusSolicitacao,
  venda: {
    total: number
    pagamentos: { forma: FormaPagamento; valor: number }[]
  } | null
): string {
  if (venda) {
    // Venda antiga pode não ter o detalhe das formas.
    return [`Pago ${formatarBRL(venda.total)}`, descreverPagamentos(venda.pagamentos)]
      .filter(Boolean)
      .join(" · ")
  }
  if (status === "ATENDIDA") return "Entregue sem venda no sistema"
  if (status === "CANCELADA") return "Nada a pagar: pedido cancelado"
  return "Ainda não pago: acontece na entrega"
}
