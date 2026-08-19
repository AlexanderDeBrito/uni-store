import { notFound } from "next/navigation"
import { CalendarDays, Clock, MapPin } from "lucide-react"
import { db } from "@/lib/db"
import { descreverVariacao } from "@/lib/produto"
import { urlDaImagem } from "@/components/imagem-produto"
import { MarcaCompleta } from "@/components/layout/marca"
import { SolicitacaoForm } from "./solicitacao-form"

export const dynamic = "force-dynamic"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const evento = await db.evento.findUnique({ where: { slug } })
  return {
    title: evento
      ? `Solicitação da congregação — ${evento.nome}`
      : "Solicitação — UNI STORE",
  }
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-2xl bg-white p-8 text-center">
      <h2 className="text-lg font-semibold text-neutral-900">{titulo}</h2>
      <p className="mt-2 text-sm text-neutral-500">{texto}</p>
    </div>
  )
}

export default async function SolicitacaoPublicaPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params

  const evento = await db.evento.findUnique({
    where: { slug },
    include: {
      produtos: {
        include: {
          variacao: { include: { produto: { include: { modelo: true } } } },
        },
      },
    },
  })
  if (!evento) notFound()

  const [setores, congregacoes] = await Promise.all([
    db.setor.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
    db.congregacao.findMany({
      where: { ativo: true },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, setorId: true, lider: true },
    }),
  ])

  const expirado = evento.prazoReserva !== null && evento.prazoReserva < new Date()
  const encerrado = evento.status === "ENCERRADO"

  // A solicitação respeita o saldo: não se pede mais do que existe. Disponível
  // é estoqueAtual menos o que já está preso por reservas.
  const pecas = evento.produtos.map((ep) => ({
    id: ep.variacao.id,
    label: `${ep.variacao.produto.nome} ${descreverVariacao(ep.variacao)}`,
    precoVenda: ep.variacao.produto.precoVenda,
    disponivel: ep.variacao.estoqueAtual - ep.variacao.estoqueReservado,
    imagemUrl: urlDaImagem(ep.variacao.produto),
  }))

  return (
    <main className="flex min-h-screen flex-col bg-neutral-950 px-4 py-10">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <MarcaCompleta tamanho={96} priority />
          <p className="mt-5 text-xs font-semibold tracking-[0.3em] text-primary uppercase">
            Solicitação da congregação
          </p>
          <h1 className="mt-2 text-3xl font-bold text-white">{evento.nome}</h1>
          {evento.descricao && (
            <p className="mt-2 text-sm text-neutral-400">{evento.descricao}</p>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-neutral-400">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="size-4" />
              {evento.dataInicio.toLocaleDateString("pt-BR")}
              {evento.dataFim &&
                ` – ${evento.dataFim.toLocaleDateString("pt-BR")}`}
            </span>
            {evento.local && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-4" />
                {evento.local}
              </span>
            )}
          </div>
        </div>

        {encerrado ? (
          <Aviso
            titulo="Solicitações encerradas"
            texto="Este evento já foi encerrado."
          />
        ) : expirado ? (
          <Aviso
            titulo="Prazo encerrado"
            texto={`O prazo para solicitações terminou em ${evento.prazoReserva?.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.`}
          />
        ) : pecas.length === 0 ? (
          <Aviso
            titulo="Peças ainda não liberadas"
            texto="As peças deste evento ainda não foram definidas. Tente novamente em breve."
          />
        ) : pecas.every((p) => p.disponivel <= 0) ? (
          <Aviso
            titulo="Peças esgotadas"
            texto="Não há saldo disponível para solicitação neste momento."
          />
        ) : (
          <SolicitacaoForm
            eventoId={evento.id}
            pecas={pecas}
            setores={setores.map((s) => ({ id: s.id, nome: s.nome }))}
            congregacoes={congregacoes}
          />
        )}

        {evento.prazoReserva && !expirado && !encerrado && (
          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-neutral-500">
            <Clock className="size-3.5" />
            Solicitações até{" "}
            {evento.prazoReserva.toLocaleString("pt-BR", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </p>
        )}
      </div>
    </main>
  )
}
