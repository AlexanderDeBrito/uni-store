import Link from "next/link"
import {
  CalendarDays,
  ClipboardList,
  Link2,
  MapPin,
  Plus,
  Ticket,
} from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { pode } from "@/lib/permissoes"
import { formatarBRL } from "@/lib/money"
import { STATUS_EVENTO } from "@/lib/constantes"
import { situacaoDaCampanha } from "@/lib/campanha"
import { formatarDataHora, paraCampoDataHora } from "@/lib/data"
import { descreverVariacao } from "@/lib/produto"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/layout/page-header"
import { EventoDialog } from "./evento-dialog"
import { CopiarLink } from "./copiar-link"
import { DuplicarEventoButton } from "./duplicar-evento"
import { LinkDialog } from "./link-dialog"

export const metadata = { title: "Eventos — UNI STORE" }

function paraInputData(data: Date | null): string {
  return data ? data.toISOString().slice(0, 10) : ""
}

/** datetime-local espera "YYYY-MM-DDTHH:mm" no horário local. */
function paraInputDataHora(data: Date | null): string {
  if (!data) return ""
  const local = new Date(data.getTime() - data.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

/** Situação do link de pedido do líder, para o cartão do evento. */
function descreverLinkDoLider(
  evento: Parameters<typeof situacaoDaCampanha>[0] & object,
  pecas: number
): string {
  if (!evento.pedidoPublicado) return "Pedido do líder: link não publicado"
  const campanha = situacaoDaCampanha(evento)
  if (!campanha.aberta) return `Pedido do líder: ${campanha.texto}`
  if (pecas === 0) return "Pedido do líder: publicado, mas sem peças para escolher"
  return evento.pedidoFechaEm
    ? `Pedido do líder: aberto até ${formatarDataHora(evento.pedidoFechaEm)}`
    : "Pedido do líder: aberto, sem prazo para fechar"
}

export default async function EventosPage() {
  const { papel } = await exigir("eventos.ver")
  const podeGerenciar = pode(papel, "eventos.gerenciar")

  const [eventos, produtos] = await Promise.all([
    db.evento.findMany({
      include: {
        _count: { select: { vendas: true, reservas: true } },
        vendas: { select: { total: true } },
        produtos: { select: { variacaoId: true } },
        reservas: {
          where: { status: "RESERVADA" },
          select: { itens: { select: { quantidade: true } } },
        },
      },
      orderBy: { dataInicio: "desc" },
    }),
    db.variacao.findMany({
      include: { produto: true },
      orderBy: [{ produto: { nome: "asc" } }, { cor: "asc" }, { tamanho: "asc" }],
    }),
  ])

  const opcoesProduto = produtos.map((v) => ({
    id: v.id,
    label: `${v.produto.nome} ${descreverVariacao(v)}`,
    precoVenda: v.produto.precoVenda,
    disponivel: v.estoqueAtual - v.estoqueReservado,
  }))

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Eventos"
        titulo="Eventos"
        subtitulo="Vigílias, conferências e ações — cada um com seu link público de reserva"
        acao={
          podeGerenciar && (
            <EventoDialog
              trigger={
                <Button className="rounded-xl">
                  <Plus className="size-4" /> Novo evento
                </Button>
              }
            />
          )
        }
      />

      {eventos.length === 0 ? (
        <div className="card-surface flex flex-col items-center gap-3 py-16 text-center">
          <CalendarDays className="size-10 text-neutral-300" />
          <p className="text-sm text-texto-fraco">
            Nenhum evento criado ainda. Crie um para gerar o link de reservas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {eventos.map((e) => {
            const receita = e.vendas.reduce((a, v) => a + v.total, 0)
            const pecasReservadas = e.reservas.reduce(
              (a, r) => a + r.itens.reduce((s, i) => s + i.quantidade, 0),
              0
            )
            const encerrado = e.status === "ENCERRADO"
            const linkExpirado =
              e.prazoReserva !== null && e.prazoReserva < new Date()
            const produtosNoLink = e.produtos.length
            const linkDoLider = descreverLinkDoLider(e, produtosNoLink)

            return (
              <div key={e.id} className="card-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-texto-forte">{e.nome}</h2>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          e.status === "ATIVO"
                            ? "bg-neutral-900 text-white"
                            : encerrado
                              ? "bg-muted text-texto-tenue"
                              : "border border-linha bg-superficie-2 text-texto-medio"
                        }`}
                      >
                        {STATUS_EVENTO[e.status as keyof typeof STATUS_EVENTO]}
                      </span>
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-texto-fraco">
                      <span className="flex items-center gap-1">
                        <CalendarDays className="size-3.5" />
                        {e.dataInicio.toLocaleDateString("pt-BR")}
                        {e.dataFim &&
                          ` – ${e.dataFim.toLocaleDateString("pt-BR")}`}
                      </span>
                      {e.local && (
                        <span className="flex items-center gap-1">
                          <MapPin className="size-3.5" />
                          {e.local}
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                {/* Estado do link público */}
                <div
                  className={`mt-4 rounded-xl px-3 py-2.5 text-xs ${
                    produtosNoLink === 0
                      ? "bg-superficie-2 text-texto-fraco"
                      : linkExpirado
                        ? "bg-destructive/5 text-destructive"
                        : "bg-muted text-texto-medio"
                  }`}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <Link2 className="size-3.5" />
                    {produtosNoLink === 0
                      ? "Link sem peças configuradas — ninguém consegue reservar"
                      : linkExpirado
                        ? `Link expirou em ${e.prazoReserva?.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
                        : e.prazoReserva
                          ? `${produtosNoLink} peça(s) no link · aceita até ${e.prazoReserva.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
                          : `${produtosNoLink} peça(s) no link · sem prazo de expiração`}
                  </span>
                </div>
                <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-muted px-3 py-2.5 text-xs font-medium text-texto-medio">
                  <ClipboardList className="size-3.5 shrink-0" />
                  {linkDoLider}
                </p>

                <div className="mt-4 grid grid-cols-4 gap-3 border-t border-linha-suave pt-4">
                  <div>
                    <p className="eyebrow mb-0.5">Vendas</p>
                    <p className="text-sm font-bold">{e._count.vendas}</p>
                  </div>
                  <div>
                    <p className="eyebrow mb-0.5">Reservas</p>
                    <p className="text-sm font-bold">{e._count.reservas}</p>
                  </div>
                  <div>
                    <p className="eyebrow mb-0.5">Peças presas</p>
                    <p className="text-sm font-bold">{pecasReservadas}</p>
                  </div>
                  <div>
                    <p className="eyebrow mb-0.5">Receita</p>
                    <p className="text-sm font-bold">{formatarBRL(receita)}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {podeGerenciar && (
                    <LinkDialog
                      eventoId={e.id}
                      eventoNome={e.nome}
                      slug={e.slug}
                      prazoInicial={paraInputDataHora(e.prazoReserva)}
                      dataInicioInicial={paraInputData(e.dataInicio)}
                      dataFimInicial={paraInputData(e.dataFim)}
                      statusInicial={e.status}
                      pedido={{
                        publicado: e.pedidoPublicado,
                        abreEm: paraCampoDataHora(e.pedidoAbreEm),
                        fechaEm: paraCampoDataHora(e.pedidoFechaEm),
                        maxPecas: e.pedidoMaxPecas,
                      }}
                      trigger={
                        <Button size="sm" className="rounded-xl">
                          <Link2 className="size-4" /> Configurar link
                        </Button>
                      }
                    />
                  )}
                  <CopiarLink slug={e.slug} />
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    nativeButton={false}
                    render={
                      <a
                        href={`/r/${e.slug}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      />
                    }
                  >
                    <Ticket className="size-4" /> Abrir
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    nativeButton={false}
                    render={<Link href={`/reservas?evento=${e.id}`} />}
                  >
                    Reservas
                  </Button>
                  {podeGerenciar && (
                    <>
                      <EventoDialog
                        evento={{
                          id: e.id,
                          nome: e.nome,
                          descricao: e.descricao,
                          local: e.local,
                        }}
                        produtos={opcoesProduto}
                        selecionadosIniciais={e.produtos.map((p) => p.variacaoId)}
                        trigger={
                          <Button variant="ghost" size="sm">
                            Editar
                          </Button>
                        }
                      />
                      <DuplicarEventoButton eventoId={e.id} />
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
