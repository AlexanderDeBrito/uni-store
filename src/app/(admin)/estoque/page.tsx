import Link from "next/link"
import { Boxes, History, PackagePlus, SlidersHorizontal } from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { consultarEstoque } from "@/lib/estoque-consulta"
import { pode } from "@/lib/permissoes"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { FiltrosEstoque } from "./filtros-estoque"
import { EntradaDialog } from "./entrada-dialog"
import { AjusteDialog } from "./ajuste-dialog"
import { ReservadoDialog } from "./reservado-dialog"

export const metadata = { title: "Estoque — UNI STORE" }

export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ produto?: string; q?: string }>
}) {
  const { papel } = await exigir("estoque.ver")
  const { produto: produtoId, q } = await searchParams
  await liberarReservasVencidas()

  const [linhas, produtos] = await Promise.all([
    consultarEstoque({ produtoId, busca: q?.trim() }),
    db.produto.findMany({
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
  ])

  const lista = linhas.map((l) => ({
    id: l.id,
    label: `${l.produto} ${l.variacao}`,
    estoqueAtual: l.saldo,
    reservado: l.reservado,
  }))

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Inventário"
        titulo="Estoque"
        subtitulo="Disponível = saldo − reservado. Toque no reservado para ver de onde vem."
        acao={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="rounded-xl"
              nativeButton={false}
              render={<Link href="/estoque/movimentacoes" />}
            >
              <History className="size-4" /> Histórico
            </Button>
            {pode(papel, "estoque.movimentar") && (
              <>
                <AjusteDialog
                  variacoes={lista}
                  trigger={
                    <Button variant="outline" className="rounded-xl">
                      <SlidersHorizontal className="size-4" /> Ajuste
                    </Button>
                  }
                />
                <EntradaDialog
                  variacoes={lista}
                  trigger={
                    <Button className="rounded-xl">
                      <PackagePlus className="size-4" /> Registrar entrada
                    </Button>
                  }
                />
              </>
            )}
          </div>
        }
      />

      <FiltrosEstoque produtos={produtos} resultados={linhas.length} />

      {linhas.length === 0 ? (
        produtoId || q?.trim() ? (
          <NadaNoFiltro icone={Boxes} titulo="Nenhuma variação neste filtro" />
        ) : (
          <EstadoVazio
            icone={Boxes}
            titulo="Nenhuma peça no estoque"
            texto="O estoque nasce do cadastro do produto, com as cores e os tamanhos."
            acao={
              pode(papel, "produtos.gerenciar") && (
                <IrPara href="/produtos">Cadastrar produto</IrPara>
              )
            }
          />
        )
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th-label pl-4 sm:pl-6">Produto</th>
                  <th className="th-label hidden sm:table-cell">Variação</th>
                  <th className="th-label hidden text-right lg:table-cell">
                    Entradas
                  </th>
                  <th className="th-label hidden text-right lg:table-cell">
                    Saídas
                  </th>
                  <th className="th-label px-2 text-right sm:px-4">Saldo</th>
                  <th className="th-label px-2 text-right sm:px-4">
                    <span className="sm:hidden">Res.</span>
                    <span className="hidden sm:inline">Reservado</span>
                  </th>
                  <th className="th-label pr-4 pl-2 text-right sm:pr-6 sm:pl-4">
                    <span className="sm:hidden">Disp.</span>
                    <span className="hidden sm:inline">Disponível</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {linhas.map((l) => (
                  <tr
                    key={l.id}
                    className="transition-colors hover:bg-superficie-2/60"
                  >
                    <td className="py-4 pr-2 pl-4 sm:pr-4 sm:pl-6">
                      <div className="flex items-center gap-2.5">
                        <span className="hidden size-8 shrink-0 items-center justify-center rounded-lg bg-muted sm:flex">
                          <Boxes className="size-4 text-texto-fraco" />
                        </span>
                        <div className="text-sm">
                          <p className="font-medium text-texto-forte">
                            {l.produto}
                          </p>
                          <p className="text-texto-medio sm:hidden">
                            {l.variacao}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden px-4 py-4 text-sm text-texto-medio sm:table-cell">
                      {l.variacao}
                    </td>
                    <td className="hidden px-4 py-4 text-right text-sm text-texto-tenue tabular-nums lg:table-cell">
                      {l.entradas}
                    </td>
                    <td className="hidden px-4 py-4 text-right text-sm text-texto-tenue tabular-nums lg:table-cell">
                      {l.saidas}
                    </td>
                    <td className="px-2 py-4 text-right text-sm text-texto-medio tabular-nums sm:px-4">
                      {l.saldo}
                    </td>
                    <td className="px-2 py-4 text-right text-sm text-texto-fraco tabular-nums sm:px-4">
                      {l.reservado > 0 ? <ReservadoDialog linha={l} /> : "0"}
                    </td>
                    <td
                      className={`py-4 pr-4 pl-2 text-right text-sm font-bold tabular-nums sm:pr-6 sm:pl-4 ${
                        l.disponivel <= 0 ? "text-destructive" : "text-texto-forte"
                      }`}
                    >
                      {l.disponivel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
