import { ClipboardList, Factory, Package, Users } from "lucide-react"
import { exigir } from "@/lib/auth"
import {
  consolidadoEmTexto,
  consultarConsolidado,
  previaDoPedido,
} from "@/lib/consolidado-solicitacoes"
import { O_QUE_E } from "@/lib/constantes"
import { pode } from "@/lib/permissoes"
import {
  consultarSolicitacoes,
  opcoesDeFiltro,
  type FiltrosDeSolicitacao,
} from "@/lib/solicitacoes-consulta"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { PaginacaoVendas } from "../vendas/paginacao-vendas"
import { CopiarTabela } from "./copiar-tabela"
import { FiltrosSolicitacoes } from "./filtros-solicitacoes"
import { GerarPedidoDialog } from "./gerar-pedido-dialog"
import { ListaSolicitacoes } from "./lista-solicitacoes"
import { TabelaConsolidada } from "./tabela-consolidada"

export const metadata = { title: "Solicitações — UNI STORE" }

function Indicador({
  icone: Icone,
  rotulo,
  valor,
}: {
  icone: typeof Users
  rotulo: string
  valor: number
}) {
  return (
    <div className="card-surface flex items-center gap-3 p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent">
        <Icone className="size-4 text-accent-foreground" />
      </span>
      <div className="min-w-0">
        <p className="eyebrow">{rotulo}</p>
        <p className="text-lg font-bold text-texto-forte tabular-nums">
          {valor.toLocaleString("pt-BR")}
        </p>
      </div>
    </div>
  )
}

export default async function SolicitacoesPage({
  searchParams,
}: {
  searchParams: Promise<FiltrosDeSolicitacao>
}) {
  const { papel } = await exigir("solicitacoes.ver")
  const podeGerenciar = pode(papel, "solicitacoes.gerenciar")
  const filtros = await searchParams

  const [{ linhas, quantidade, pagina, paginas, resumo }, opcoes] =
    await Promise.all([consultarSolicitacoes(papel, filtros), opcoesDeFiltro()])

  // O consolidado é de uma campanha só: misturar geraria um lote errado.
  const campanha = opcoes.eventos.find((e) => e.id === filtros.evento)
  const setor = opcoes.setores.find((s) => s.id === filtros.setor)
  const congregacao = opcoes.congregacoes.find((c) => c.id === filtros.congregacao)
  const parcial = Boolean(setor || congregacao)
  const [consolidado, previa] = campanha
    ? await Promise.all([
        consultarConsolidado({
          eventoId: campanha.id,
          setorId: setor?.id,
          congregacaoId: congregacao?.id,
        }),
        podeGerenciar && !parcial ? previaDoPedido(campanha.id) : null,
      ])
    : [null, null]

  const filtrou = Object.entries(filtros).some(
    ([chave, valor]) => chave !== "pagina" && valor
  )

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Eventos"
        titulo="Solicitações das congregações"
        subtitulo={O_QUE_E.pedido}
      />

      <FiltrosSolicitacoes {...opcoes} />
      <p role="status" className="mb-4 text-sm text-texto-fraco">
        {quantidade.toLocaleString("pt-BR")}{" "}
        {quantidade === 1 ? "solicitação" : "solicitações"}
        {filtrou && " no filtro atual"}
      </p>

      <div data-tour="resumo" className="mb-6 grid gap-3 sm:grid-cols-3">
        <Indicador
          icone={ClipboardList}
          rotulo="Pedidos não cancelados"
          valor={resumo.pedidos}
        />
        <Indicador icone={Users} rotulo="Pessoas" valor={resumo.pessoas} />
        <Indicador
          icone={Package}
          rotulo="Peças a produzir"
          valor={resumo.aProduzir}
        />
      </div>

      {!consolidado && quantidade > 0 && (
        <p className="card-surface mb-6 px-6 py-4 text-sm text-texto-medio">
          Escolha uma campanha no filtro para ver quanto produzir por modelo, cor
          e tamanho.
        </p>
      )}
      {campanha && consolidado && consolidado.modelos.length > 0 && (
        <section className="card-surface mb-6 overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-linha-suave px-6 py-4">
            <div className="max-w-xl min-w-0">
              <h2 className="text-base font-semibold text-texto-forte">
                Quanto produzir: {campanha.nome}
              </h2>
              <p className="mt-0.5 text-sm text-texto-fraco">
                {congregacao
                  ? `Só ${congregacao.nome}. `
                  : setor
                    ? `Só o setor ${setor.nome}. `
                    : ""}
                “A produzir” são os pedidos aprovados que ainda não foram para a
                fábrica. Busca, status, período e quem enviou não mudam esta
                tabela.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CopiarTabela texto={consolidadoEmTexto(consolidado)} />
              {previa && previa.itens.length > 0 && (
                <GerarPedidoDialog
                  eventoId={campanha.id}
                  eventoNome={campanha.nome}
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
            </div>
            {podeGerenciar && parcial && consolidado.total.aProduzir > 0 && (
              <p className="w-full text-sm text-texto-fraco">
                O pedido de produção leva a campanha inteira. Tire os filtros de
                setor e congregação para gerar.
              </p>
            )}
            {podeGerenciar &&
              consolidado.total.aProduzir === 0 &&
              consolidado.total.recebido > 0 && (
                <p className="w-full text-sm text-texto-fraco">
                  Aprove os pedidos recebidos para gerar o pedido de produção.
                </p>
              )}
          </div>
          <TabelaConsolidada {...consolidado} />
        </section>
      )}

      {linhas.length > 0 ? (
        <ListaSolicitacoes
          solicitacoes={linhas}
          podeGerenciar={podeGerenciar}
          podeEntregar={pode(papel, "solicitacoes.entregar")}
        />
      ) : filtrou ? (
        <NadaNoFiltro
          icone={ClipboardList}
          titulo="Nenhuma solicitação neste filtro"
        />
      ) : (
        <EstadoVazio
          icone={ClipboardList}
          titulo="Nenhuma solicitação ainda"
          texto="Os pedidos chegam pelo link do líder, publicado em Eventos."
          acao={
            pode(papel, "eventos.gerenciar") && (
              <IrPara href="/eventos">Configurar links</IrPara>
            )
          }
        />
      )}
      {paginas > 1 && <PaginacaoVendas pagina={pagina} paginas={paginas} />}
    </div>
  )
}
