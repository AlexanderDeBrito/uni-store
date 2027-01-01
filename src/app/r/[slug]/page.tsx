import type { Metadata } from "next"
import { cache } from "react"
import { CalendarDays, Clock, MapPin } from "lucide-react"
import { formatarData, formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { descreverVariacao } from "@/lib/produto"
import { RESERVA_INDISPONIVEL, situacaoDaReserva } from "@/lib/reservas"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { MarcaCompleta } from "@/components/layout/marca"
import {
  AvisoPublico,
  MolduraPublica,
} from "@/components/pedido/moldura-publica"
import { ReservaForm } from "./reserva-form"

export const dynamic = "force-dynamic"

const buscarEvento = cache((slug: string) =>
  db.evento.findUnique({ where: { slug } })
)

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const evento = await buscarEvento((await params).slug)
  return {
    title: evento?.reservaPublicada
      ? `Reservar — ${evento.nome}`
      : "Reserva — UNI STORE",
    robots: { index: false, follow: false },
  }
}

export default async function ReservaPublicaPage({ params }: Props) {
  const evento = await buscarEvento((await params).slug)
  // Link inexistente e não publicado respondem igual.
  if (!evento?.reservaPublicada) {
    return (
      <MolduraPublica etiqueta="Reserva de evento">
        <AvisoPublico {...RESERVA_INDISPONIVEL} />
      </MolduraPublica>
    )
  }
  const situacao = situacaoDaReserva(evento)

  // Fechada: as opções do formulário nem são lidas.
  if (situacao.aberta) await liberarReservasVencidas()
  const [produtos, setores, congregacoes] = situacao.aberta
    ? await Promise.all([
        db.eventoProduto.findMany({
          where: { eventoId: evento.id },
          include: { variacao: { include: { produto: true } } },
        }),
        db.setor.findMany({
          where: { ativo: true },
          orderBy: { nome: "asc" },
          select: { id: true, nome: true },
        }),
        // Só o que o seletor usa: o nome do líder não vai ao navegador.
        db.congregacao.findMany({
          where: { ativo: true },
          orderBy: { nome: "asc" },
          select: { id: true, nome: true, setorId: true },
        }),
      ])
    : [[], [], []]

  // Só entram peças escolhidas para este evento e que ainda têm saldo livre.
  const disponiveis = produtos
    .map((ep) => ({
      id: ep.variacao.id,
      label: `${ep.variacao.produto.nome} ${descreverVariacao(ep.variacao)}`,
      precoVenda: ep.variacao.produto.precoVenda,
      precoDinheiro: ep.variacao.produto.precoDinheiro,
      disponivel: ep.variacao.estoqueAtual - ep.variacao.estoqueReservado,
    }))
    .filter((p) => p.disponivel > 0)

  return (
    <main className="flex min-h-screen flex-col bg-neutral-950 px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-8 flex flex-col items-center text-center">
          <MarcaCompleta tamanho={96} priority />
          <h1 className="mt-5 text-3xl font-bold text-white">{evento.nome}</h1>
          <p className="mt-2 text-sm text-neutral-300">
            Reserve peças que já estão prontas. Elas ficam separadas para você até
            a data que aparece na confirmação, e o pagamento é na retirada.
          </p>
          {evento.descricao && (
            <p className="mt-2 text-sm text-neutral-400">{evento.descricao}</p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-neutral-400">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="size-4" />
              {formatarData(evento.dataInicio)}
              {evento.dataFim &&
                ` – ${formatarData(evento.dataFim)}`}
            </span>
            {evento.local && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-4" />
                {evento.local}
              </span>
            )}
          </div>
        </div>

        {!situacao.aberta ? (
          <AvisoPublico {...situacao} />
        ) : produtos.length === 0 ? (
          <AvisoPublico
            titulo="Reservas ainda não liberadas"
            texto="As peças deste evento ainda não foram disponibilizadas para reserva. Tente novamente em breve."
          />
        ) : disponiveis.length === 0 ? (
          <AvisoPublico
            titulo="Peças esgotadas"
            texto="Todas as peças deste evento já foram reservadas."
          />
        ) : (
          <ReservaForm
            eventoId={evento.id}
            maximoDePecas={evento.reservaMaxPecas}
            produtos={disponiveis}
            setores={setores}
            congregacoes={congregacoes}
          />
        )}

        {evento.prazoReserva && situacao.aberta && (
          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-neutral-400">
            <Clock className="size-3.5" />
            Reservas até {formatarDataHora(evento.prazoReserva)} (horário de
            Brasília)
          </p>
        )}
      </div>
    </main>
  )
}
