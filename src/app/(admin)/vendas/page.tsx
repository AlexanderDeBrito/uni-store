import Link from "next/link"
import { Plus } from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { formatarBRL } from "@/lib/money"
import { pode } from "@/lib/permissoes"
import { consultarVendas, type FiltrosDeVenda } from "@/lib/vendas-consulta"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/layout/page-header"
import { FiltrosVendas } from "./filtros-vendas"
import { PaginacaoVendas } from "./paginacao-vendas"
import { VendasTabela } from "./vendas-tabela"

export const metadata = { title: "Vendas — UNI STORE" }

export default async function VendasPage({
  searchParams,
}: {
  searchParams: Promise<FiltrosDeVenda>
}) {
  const { papel } = await exigir("vendas.ver")
  const filtros = await searchParams

  const [consulta, eventos, setores] = await Promise.all([
    consultarVendas(papel, filtros),
    db.evento.findMany({
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
    db.setor.findMany({
      orderBy: { nome: "asc" },
      select: { id: true, nome: true },
    }),
  ])
  const { linhas, quantidade, total, pagina, paginas } = consulta

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Movimento"
        titulo="Vendas"
        subtitulo={`${quantidade.toLocaleString("pt-BR")} venda${quantidade === 1 ? "" : "s"} · ${formatarBRL(total)} no filtro atual`}
        acao={
          <Button
            className="rounded-xl"
            nativeButton={false}
            render={<Link href="/vendas/nova" />}
          >
            <Plus className="size-4" /> Nova venda
          </Button>
        }
      />

      <FiltrosVendas eventos={eventos} setores={setores} />

      <VendasTabela
        vendas={linhas}
        veLucro={consulta.veLucro}
        veResponsavel={consulta.veResponsavel}
        podeEditar={pode(papel, "vendas.editar")}
        podeExcluir={pode(papel, "vendas.excluir")}
      />

      {paginas > 1 && <PaginacaoVendas pagina={pagina} paginas={paginas} />}
    </div>
  )
}
