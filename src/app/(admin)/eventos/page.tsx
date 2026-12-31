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
import { O_QUE_E, STATUS_EVENTO } from "@/lib/constantes"
import { formatarData, paraCampoData, paraCampoDataHora } from "@/lib/data"
import {
  linkDeReserva,
  linkDoLider,
  type LinkDoEvento,
} from "@/lib/links-do-evento"
import { descreverVariacao } from "@/lib/produto"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { Button } from "@/components/ui/button"
import { EstadoVazio } from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { EventoDialog } from "./evento-dialog"
import { CopiarLink } from "./copiar-link"
import { DuplicarEventoButton } from "./duplicar-evento"
import { LinkDialog } from "./link-dialog"

export const metadata = { title: "Eventos — UNI STORE" }

const ESTADO_DO_LINK: Record<LinkDoEvento["estado"], [string, string]> = {
  ABERTO: ["Aberto", "bg-primary text-neutral-950"],
  FECHADO: ["Fechado", "bg-destructive/10 text-destructive"],
  NAO_PUBLICADO: ["Não publicado", "bg-superficie text-texto-medio"],
}

/** Um dos links públicos do evento: situação, janela e o que falta para abrir. */
function EstadoDoLink({
  icone: Icone,
  nome,
  link,
}: {
  icone: typeof Ticket
  nome: string
  link: LinkDoEvento
}) {
  const [rotulo, cor] = ESTADO_DO_LINK[link.estado]
  return (
    <div className="rounded-xl bg-muted px-3 py-2.5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-texto-forte">
        <Icone className="size-4 shrink-0" /> {nome}
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cor}`}>
          {rotulo}
        </span>
      </p>
      <p className="mt-1 text-xs text-texto-medio">{link.texto}</p>
    </div>
  )
}

export default async function EventosPage() {
  const { papel } = await exigir("eventos.ver")
  const podeGerenciar = pode(papel, "eventos.gerenciar")
  await liberarReservasVencidas()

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
        subtitulo="Cada evento tem dois links públicos, publicados separadamente"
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

      <div className="mb-5 space-y-1 text-sm text-texto-medio">
        <p>{O_QUE_E.reserva}</p>
        <p>{O_QUE_E.pedido}</p>
      </div>

      {eventos.length === 0 ? (
        <EstadoVazio
          icone={CalendarDays}
          titulo="Nenhum evento criado"
          texto={
            podeGerenciar
              ? "Crie o primeiro para ter os links de reserva e de pedido do líder."
              : "Um administrador precisa criar o evento e publicar os links."
          }
          acao={
            podeGerenciar && (
              <EventoDialog
                trigger={
                  <Button variant="outline" className="rounded-xl">
                    Criar evento
                  </Button>
                }
              />
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {eventos.map((e) => {
            const receita = e.vendas.reduce((a, v) => a + v.total, 0)
            const pecasReservadas = e.reservas.reduce(
              (a, r) => a + r.itens.reduce((s, i) => s + i.quantidade, 0),
              0
            )
            const encerrado = e.status === "ENCERRADO"
            const pecasNosLinks = e.produtos.length

            return (
              <div key={e.id} className="card-surface p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="min-w-0 font-semibold break-words text-texto-forte">
                        {e.nome}
                      </h2>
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
                        {formatarData(e.dataInicio)}
                        {e.dataFim &&
                          ` – ${formatarData(e.dataFim)}`}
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

                <div className="mt-4 space-y-2">
                  <EstadoDoLink
                    icone={Ticket}
                    nome="Link de reserva"
                    link={linkDeReserva(e, pecasNosLinks)}
                  />
                  <EstadoDoLink
                    icone={ClipboardList}
                    nome="Link de pedido do líder"
                    link={linkDoLider(e, pecasNosLinks)}
                  />
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 border-t border-linha-suave pt-4">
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
                      dataInicioInicial={paraCampoData(e.dataInicio)}
                      dataFimInicial={paraCampoData(e.dataFim)}
                      statusInicial={e.status}
                      reserva={{
                        publicada: e.reservaPublicada,
                        prazo: paraCampoDataHora(e.prazoReserva),
                        maxPecas: e.reservaMaxPecas,
                        expiraHoras: e.reservaExpiraHoras,
                      }}
                      pedido={{
                        publicado: e.pedidoPublicado,
                        abreEm: paraCampoDataHora(e.pedidoAbreEm),
                        fechaEm: paraCampoDataHora(e.pedidoFechaEm),
                        maxPecas: e.pedidoMaxPecas,
                      }}
                      trigger={
                        <Button size="sm" className="rounded-xl">
                          <Link2 className="size-4" /> Configurar links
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
