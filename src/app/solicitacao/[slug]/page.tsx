import type { Metadata } from "next"
import { cache } from "react"
import { Clock } from "lucide-react"
import { urlDaImagem } from "@/components/imagem-produto"
import {
  AvisoPublico,
  MolduraPublica,
} from "@/components/pedido/moldura-publica"
import { verPedido } from "@/lib/acompanhamento"
import { LINK_INDISPONIVEL, situacaoDaCampanha } from "@/lib/campanha"
import { formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { descreverItem } from "@/lib/estoque-preso"
import {
  clienteGoogle,
  identificacaoDisponivel,
  lerLider,
  loginSimuladoAtivo,
} from "@/lib/lider-identidade"
import { motivoDaTrava } from "@/lib/pedido-lider"
import { INCLUIR_NO_RESUMO } from "@/lib/pedido-resumo"
import { PedidoDoLider } from "./pedido-do-lider"
import { PreLogin } from "./pre-login"

export const dynamic = "force-dynamic"

const ETIQUETA = "Pedido da congregação"
const EXPLICACAO =
  "Aqui o líder encomenda as peças da congregação. É uma encomenda para produzir: nenhuma peça fica separada, e o pagamento é na entrega."

const buscarCampanha = cache((slug: string) =>
  db.evento.findUnique({
    where: { slug },
    select: {
      id: true,
      nome: true,
      status: true,
      pedidoPublicado: true,
      pedidoAbreEm: true,
      pedidoFechaEm: true,
      pedidoMaxPecas: true,
    },
  })
)

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const evento = await buscarCampanha((await params).slug)
  return {
    title: evento?.pedidoPublicado
      ? `${ETIQUETA} — ${evento.nome}`
      : "Pedido — UNI STORE",
    robots: { index: false, follow: false },
  }
}

export default async function PedidoDoLiderPage({ params }: Props) {
  const { slug } = await params
  const evento = await buscarCampanha(slug)
  const campanha = situacaoDaCampanha(evento)

  if (!evento?.pedidoPublicado) {
    return (
      <MolduraPublica etiqueta={ETIQUETA}>
        <AvisoPublico {...LINK_INDISPONIVEL} />
      </MolduraPublica>
    )
  }
  // Sem como saber quem pede, a página fecha: nunca aceita pedido anônimo.
  if (!identificacaoDisponivel()) {
    return (
      <MolduraPublica etiqueta={ETIQUETA} titulo={evento.nome}>
        <AvisoPublico
          titulo="Pedidos indisponíveis no momento"
          texto="Tente novamente mais tarde ou fale com quem enviou o link."
        />
      </MolduraPublica>
    )
  }

  const lider = await lerLider()
  if (!lider) {
    return (
      <MolduraPublica
        etiqueta={ETIQUETA}
        titulo={evento.nome}
        explicacao={EXPLICACAO}
      >
        {campanha.aberta ? (
          <PreLogin clientId={clienteGoogle()} simulado={loginSimuladoAtivo()} />
        ) : (
          <AvisoPublico {...campanha} />
        )}
      </MolduraPublica>
    )
  }

  // Sempre o pedido desta conta nesta campanha.
  const pedido = await db.solicitacao.findUnique({
    where: { eventoId_googleSub: { eventoId: evento.id, googleSub: lider.sub } },
    include: INCLUIR_NO_RESUMO,
  })
  const trava = pedido
    ? motivoDaTrava(pedido, campanha)
    : campanha.aberta
      ? null
      : campanha.texto

  // Fechado para esta pessoa: as opções do formulário nem vão ao navegador.
  const [pecas, setores, congregacoes] = trava
    ? [[], [], []]
    : await Promise.all([
        listarPecas(evento.id),
        db.setor.findMany({
          where: { ativo: true },
          orderBy: { nome: "asc" },
          select: { id: true, nome: true },
        }),
        db.congregacao.findMany({
          where: { ativo: true, setor: { ativo: true } },
          orderBy: { nome: "asc" },
          select: { id: true, nome: true, setorId: true },
        }),
      ])

  return (
    <MolduraPublica
      etiqueta={ETIQUETA}
      titulo={evento.nome}
      explicacao={EXPLICACAO}
    >
      <PedidoDoLider
        // Outra conta começa do zero, sem o que a anterior digitou.
        key={lider.sub}
        slug={slug}
        lider={{ nome: lider.nome, email: lider.email }}
        pedido={pedido && verPedido(pedido)}
        conteudo={
          pedido && !trava
            ? {
                congregacaoId: pedido.congregacaoId,
                liderNome: pedido.liderNome,
                liderTelefone: pedido.liderTelefone ?? "",
                formaPagamento: pedido.formaPagamento ?? "",
                observacoes: pedido.observacoes ?? "",
                itens: pedido.itens.map((i) => ({
                  pessoaNome: i.pessoaNome,
                  variacaoId: i.variacaoId,
                  quantidade: i.quantidade,
                })),
              }
            : null
        }
        versao={pedido?.alteracoesLider ?? null}
        trava={trava}
        pecas={pecas}
        setores={setores}
        congregacoes={congregacoes}
        maximoDePecas={evento.pedidoMaxPecas}
      />
      {campanha.aberta && evento.pedidoFechaEm && (
        <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-sm text-neutral-300">
          <Clock className="size-4" />
          Pedidos até {formatarDataHora(evento.pedidoFechaEm)} (horário de Brasília)
        </p>
      )}
    </MolduraPublica>
  )
}

/** Peças da campanha. Saldo não aparece: o pedido não depende dele. */
async function listarPecas(eventoId: string) {
  const liberadas = await db.eventoProduto.findMany({
    where: { eventoId, variacao: { produto: { ativo: true } } },
    include: {
      variacao: { include: { produto: { include: { modelo: true } } } },
    },
    orderBy: [
      { variacao: { produto: { nome: "asc" } } },
      { variacao: { cor: "asc" } },
      { variacao: { tamanho: "asc" } },
    ],
  })
  return liberadas.map(({ variacao }) => ({
    id: variacao.id,
    descricao: descreverItem(variacao),
    precoVenda: variacao.produto.precoVenda,
    precoDinheiro: variacao.produto.precoDinheiro,
    imagemUrl: urlDaImagem(variacao.produto),
  }))
}
