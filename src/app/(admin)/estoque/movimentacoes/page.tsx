import Link from "next/link"
import { ArrowLeft, History } from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { TIPOS_MOVIMENTACAO } from "@/lib/constantes"
import {
  consultarMovimentacoes,
  type FiltrosDeMovimentacao,
} from "@/lib/estoque-consulta"
import { formatarBRL } from "@/lib/money"
import { pode } from "@/lib/permissoes"
import { descreverVariacao } from "@/lib/produto"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { PaginacaoVendas } from "../../vendas/paginacao-vendas"
import { FiltrosMovimentacoes } from "./filtros-movimentacoes"

export const metadata = {
  title: "Histórico de movimentação — UNI STORE",
}

export default async function MovimentacoesPage({
  searchParams,
}: {
  searchParams: Promise<FiltrosDeMovimentacao>
}) {
  const { papel } = await exigir("estoque.ver")
  const filtros = await searchParams

  const [consulta, produtos] = await Promise.all([
    consultarMovimentacoes(papel, filtros),
    db.produto.findMany({
      orderBy: { nome: "asc" },
      select: {
        id: true,
        nome: true,
        variacoes: {
          select: { id: true, cor: true, tamanho: true },
          orderBy: [{ cor: "asc" }, { tamanho: "asc" }],
        },
      },
    }),
  ])
  const { linhas, quantidade, pagina, paginas, veCusto, veResponsavel } =
    consulta
  const filtrou = Object.entries(filtros).some(
    ([chave, valor]) => chave !== "pagina" && valor
  )

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Inventário"
        titulo="Histórico de movimentação"
        subtitulo={`${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? "movimentação" : "movimentações"} no filtro atual`}
        acao={
          <Button
            variant="outline"
            className="rounded-xl"
            nativeButton={false}
            render={<Link href="/estoque" />}
          >
            <ArrowLeft className="size-4" /> Voltar ao estoque
          </Button>
        }
      />

      <FiltrosMovimentacoes
        produtos={produtos.map((p) => ({
          id: p.id,
          nome: p.nome,
          variacoes: p.variacoes.map((v) => ({
            id: v.id,
            nome: descreverVariacao(v),
          })),
        }))}
      />

      {linhas.length === 0 ? (
        filtrou ? (
          <NadaNoFiltro icone={History} titulo="Nenhuma movimentação neste filtro" />
        ) : (
          <EstadoVazio
            icone={History}
            titulo="Nenhuma movimentação ainda"
            texto="Entradas, vendas e ajustes aparecem aqui assim que acontecem."
            acao={
              pode(papel, "estoque.movimentar") && (
                <IrPara href="/estoque">Registrar entrada</IrPara>
              )
            }
          />
        )
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th-label pl-6">Data</th>
                  <th className="th-label">Produto</th>
                  <th className="th-label">Tipo</th>
                  <th className="th-label">Origem</th>
                  <th className="th-label text-right">Qtd.</th>
                  {veCusto && (
                    <th className="th-label text-right">Custo unit.</th>
                  )}
                  {veResponsavel && <th className="th-label">Responsável</th>}
                  <th className="th-label pr-6">Observação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {linhas.map((m) => {
                  const tipo = TIPOS_MOVIMENTACAO[m.tipo]
                  return (
                    <tr
                      key={m.id}
                      className="transition-colors hover:bg-superficie-2/60"
                    >
                      <td className="py-3 pr-4 pl-6 whitespace-nowrap text-texto-fraco">
                        {m.data}
                      </td>
                      <td className="min-w-40 px-4 py-3 font-medium text-texto-forte">
                        {m.descricao}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={tipo.entrada ? "secondary" : "outline"}>
                          {tipo.label}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-texto-medio">
                        {m.origem}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-medium whitespace-nowrap tabular-nums ${
                          tipo.entrada ? "text-texto-forte" : "text-texto-fraco"
                        }`}
                      >
                        {tipo.entrada ? "+" : "−"}
                        {m.quantidade}
                      </td>
                      {veCusto && (
                        <td className="px-4 py-3 text-right whitespace-nowrap text-texto-fraco tabular-nums">
                          {formatarBRL(m.custoUnitario)}
                        </td>
                      )}
                      {veResponsavel && (
                        <td className="px-4 py-3 text-texto-medio">
                          {m.responsavel ?? "—"}
                        </td>
                      )}
                      <td className="min-w-48 px-4 py-3 pr-6 text-texto-fraco">
                        {m.pedido ? (
                          <>
                            <Link
                              href={`/pedidos#${m.pedido.id}`}
                              className="text-texto-medio underline underline-offset-4"
                            >
                              Pedido {m.pedido.nome}
                            </Link>
                            {m.pedido.recebidoEm &&
                              ` · recebimento de ${m.pedido.recebidoEm}`}
                          </>
                        ) : (
                          (m.observacao ?? "—")
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {paginas > 1 && <PaginacaoVendas pagina={pagina} paginas={paginas} />}
    </div>
  )
}
