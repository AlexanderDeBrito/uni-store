import { ClipboardList, Factory, Package, Users } from "lucide-react"
import type { Prisma, StatusSolicitacao } from "@prisma/client"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { pode } from "@/lib/permissoes"
import { descreverVariacao } from "@/lib/produto"
import { consolidarParaProducao } from "@/lib/producao"
import { formatarDataHora } from "@/lib/data"
import { labelFormaPagamento } from "@/lib/constantes"
import { ORDEM_DOS_STATUS } from "@/lib/solicitacao-status"
import { formatarBRL } from "@/lib/money"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/layout/page-header"
import { FiltrosSolicitacoes } from "./filtro-evento"
import { GerarPedidoDialog } from "./gerar-pedido-dialog"
import { ListaSolicitacoes } from "./lista-solicitacoes"

export const metadata = { title: "Solicitações — UNI STORE" }

function Indicador({
  icone: Icone,
  rotulo,
  valor,
}: {
  icone: typeof Users
  rotulo: string
  valor: string
}) {
  return (
    <div className="card-surface flex items-center gap-3 p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent">
        <Icone className="size-4 text-accent-foreground" />
      </span>
      <div className="min-w-0">
        <p className="eyebrow">{rotulo}</p>
        <p className="text-lg font-bold text-texto-forte">{valor}</p>
      </div>
    </div>
  )
}

export default async function SolicitacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ evento?: string; status?: string }>
}) {
  const { papel } = await exigir("solicitacoes.ver")
  const podeGerenciar = pode(papel, "solicitacoes.gerenciar")

  // Nome de quem da equipe fez cada coisa: só para o administrador, como no
  // histórico do estoque.
  const veResponsavel = pode(papel, "usuarios.gerenciar")

  const { evento: eventoId, status } = await searchParams
  const statusFiltro =
    status && ORDEM_DOS_STATUS.includes(status as StatusSolicitacao)
      ? (status as StatusSolicitacao)
      : undefined

  const where: Prisma.SolicitacaoWhereInput = {
    ...(eventoId ? { eventoId } : {}),
    ...(statusFiltro ? { status: statusFiltro } : {}),
  }

  const [eventos, solicitacoes] = await Promise.all([
    db.evento.findMany({
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
    db.solicitacao.findMany({
      where,
      orderBy: { criadoEm: "desc" },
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
      },
    }),
  ])

  // Consolidado de produção: quanto fabricar de cada peça. Canceladas ficam fora.
  const porPeca = new Map<string, { label: string; quantidade: number; valor: number }>()
  let totalPessoas = 0
  for (const s of solicitacoes) {
    if (s.status === "CANCELADA") continue
    // Uma pessoa que pede duas peças ocupa duas linhas, mas é uma pessoa só.
    totalPessoas += new Set(
      s.itens.map((i) => i.pessoaNome.trim().toLowerCase())
    ).size
    for (const i of s.itens) {
      const label = `${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`
      const atual = porPeca.get(i.variacaoId) ?? { label, quantidade: 0, valor: 0 }
      atual.quantidade += i.quantidade
      atual.valor += i.quantidade * i.variacao.produto.precoVenda
      porPeca.set(i.variacaoId, atual)
    }
  }
  const consolidado = [...porPeca.values()].sort((a, b) =>
    a.label.localeCompare(b.label, "pt-BR")
  )
  const totalPecas = consolidado.reduce((acc, c) => acc + c.quantidade, 0)
  const totalValor = consolidado.reduce((acc, c) => acc + c.valor, 0)

  // Prévia do pedido de produção. Só faz sentido com um evento escolhido: o
  // pedido tem um evento só, e misturar conferências geraria um lote errado.
  const eventoSelecionado = eventoId
    ? eventos.find((e) => e.id === eventoId)
    : undefined
  const aprovadas = eventoSelecionado
    ? solicitacoes.filter((s) => s.status === "APROVADA")
    : []
  const previa = aprovadas.length > 0 ? consolidarParaProducao(aprovadas) : null

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Eventos"
        titulo="Solicitações das congregações"
        subtitulo="O que cada líder pediu, pessoa por pessoa, para dimensionar a produção"
      />

      <div className="mb-4">
        <FiltrosSolicitacoes
          eventos={eventos}
          eventoSelecionado={eventoId ?? ""}
          statusSelecionado={status ?? ""}
        />
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Indicador
          icone={ClipboardList}
          rotulo="Solicitações"
          valor={String(solicitacoes.filter((s) => s.status !== "CANCELADA").length)}
        />
        <Indicador icone={Users} rotulo="Pessoas" valor={String(totalPessoas)} />
        <Indicador
          icone={Package}
          rotulo="Peças a produzir"
          valor={String(totalPecas)}
        />
      </div>

      {consolidado.length > 0 && (
        <div className="card-surface mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-linha-suave px-6 py-4">
            <div>
              <p className="eyebrow mb-0.5">Consolidado</p>
              <h2 className="text-base font-semibold text-texto-forte">
                Quanto produzir de cada peça
              </h2>
            </div>
            {podeGerenciar && previa && eventoSelecionado && previa.itens.length > 0 && (
              <GerarPedidoDialog
                eventoId={eventoSelecionado.id}
                eventoNome={eventoSelecionado.nome}
                itens={previa.itens.map((i) => ({
                  rotulo: i.rotulo,
                  quantidadePedida: i.quantidadePedida,
                }))}
                naoProduziveis={previa.naoProduziveis}
                totalPecas={previa.totalPecas}
                precoVendaSugerido={previa.precoVendaSugerido}
                trigger={
                  <Button className="rounded-xl">
                    <Factory className="size-4" /> Gerar pedido de produção
                  </Button>
                }
              />
            )}
            {podeGerenciar &&
              !previa &&
              eventoSelecionado &&
              solicitacoes.some((s) => s.status === "ABERTA") && (
                <p className="text-sm text-texto-fraco">
                  Aprove os pedidos recebidos para gerar o pedido de produção.
                </p>
              )}
          </div>
          <div className="divide-y divide-linha-suave">
            {consolidado.map((c) => (
              <div
                key={c.label}
                className="flex items-center justify-between gap-3 px-6 py-3"
              >
                <span className="min-w-0 truncate text-sm text-texto-medio">
                  {c.label}
                </span>
                <span className="shrink-0 text-sm tabular-nums">
                  <strong className="text-texto-forte">{c.quantidade}</strong>
                  <span className="ml-4 text-texto-tenue">
                    {formatarBRL(c.valor)}
                  </span>
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 bg-superficie-2/70 px-6 py-3 text-sm font-semibold">
              <span>Total</span>
              <span className="tabular-nums">
                {totalPecas}
                <span className="ml-4">{formatarBRL(totalValor)}</span>
              </span>
            </div>
          </div>
        </div>
      )}

      <ListaSolicitacoes
        podeGerenciar={podeGerenciar}
        podeEntregar={pode(papel, "solicitacoes.entregar")}
        solicitacoes={solicitacoes.map((s) => ({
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
            ? {
                nome: s.solicitanteNome ?? s.liderNome,
                email: s.solicitanteEmail,
              }
            : null,
          formaPagamento:
            s.formaPagamento && labelFormaPagamento(s.formaPagamento),
          alteracoesLider: s.alteracoesLider,
          pedidoProducao: podeGerenciar
            ? (s.pedidoProducao?.identificacao ?? null)
            : null,
          historico: s.historico.map((h) => ({
            id: h.id,
            quando: formatarDataHora(h.criadoEm),
            quem:
              h.autor === "LIDER"
                ? "Líder"
                : h.autor === "SISTEMA"
                  ? "Sistema"
                  : ((veResponsavel && h.usuario?.nome) || "Equipe"),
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
          totalPessoas: new Set(
            s.itens.map((i) => i.pessoaNome.trim().toLowerCase())
          ).size,
          // O preço que o líder viu; nas antigas, sem retrato, o de hoje.
          valor: s.itens.reduce(
            (acc, i) =>
              acc +
              i.quantidade * (i.precoUnitario ?? i.variacao.produto.precoVenda),
            0
          ),
          pessoas: s.itens.map((i) => ({
            id: i.id,
            nome: i.pessoaNome,
            peca: `${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`,
            quantidade: i.quantidade,
            precoUnitario: i.variacao.produto.precoVenda,
          })),
        }))}
      />
    </div>
  )
}
