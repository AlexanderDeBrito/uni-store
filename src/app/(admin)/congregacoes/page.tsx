import { Plus, Users } from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { CongregacaoDialog } from "./congregacao-dialog"
import { FiltroSetor } from "./filtro-setor"

export const metadata = { title: "Congregações — UNI STORE" }

export default async function CongregacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ setor?: string }>
}) {
  await exigir("organizacao.ver")
  const { setor: setorId } = await searchParams

  const [setores, congregacoes] = await Promise.all([
    db.setor.findMany({ orderBy: { nome: "asc" } }),
    db.congregacao.findMany({
      where: setorId ? { setorId } : undefined,
      include: { setor: true },
      orderBy: [{ setor: { nome: "asc" } }, { nome: "asc" }],
    }),
  ])

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Organização"
        titulo="Congregações"
        subtitulo="Congregações e líderes de jovens por setor"
        acao={
          <CongregacaoDialog
            setores={setores}
            trigger={
              <Button className="rounded-xl" disabled={setores.length === 0}>
                <Plus className="size-4" /> Nova congregação
              </Button>
            }
          />
        }
      />

      <div className="mb-4">
        <FiltroSetor setores={setores} setorSelecionado={setorId ?? ""} />
      </div>

      {congregacoes.length === 0 ? (
        setorId ? (
          <NadaNoFiltro icone={Users} titulo="Nenhuma congregação neste setor" />
        ) : (
          <EstadoVazio
            icone={Users}
            titulo="Nenhuma congregação cadastrada"
            texto={
              setores.length === 0
                ? "Toda congregação fica em um setor: cadastre o setor primeiro."
                : "Cadastre a primeira para ela aparecer nas vendas, reservas e pedidos."
            }
            acao={
              setores.length === 0 ? (
                <IrPara href="/setores">Cadastrar setor</IrPara>
              ) : (
                <CongregacaoDialog
                  setores={setores}
                  trigger={
                    <Button variant="outline" className="rounded-xl">
                      Cadastrar congregação
                    </Button>
                  }
                />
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
                  <th className="th-label pl-6">Congregação</th>
                  <th className="th-label">Setor</th>
                  <th className="th-label hidden sm:table-cell">
                    Líder de jovens
                  </th>
                  <th className="th-label">Status</th>
                  <th className="th-label pr-6 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {congregacoes.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-superficie-2/60">
                    <td className="px-4 py-4 pl-6">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <Users className="size-4 text-texto-fraco" />
                        </span>
                        <span className="text-sm font-medium text-texto-forte">
                          {c.nome}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-texto-medio">
                      {c.setor.nome}
                    </td>
                    <td className="hidden px-4 py-4 text-sm sm:table-cell">
                      {c.lider ? (
                        <span className="text-texto-fraco">{c.lider}</span>
                      ) : (
                        <span className="text-neutral-300">A definir</span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          c.ativo
                            ? "bg-neutral-900 text-white"
                            : "bg-muted text-texto-tenue"
                        }`}
                      >
                        {c.ativo ? "Ativa" : "Inativa"}
                      </span>
                    </td>
                    <td className="px-4 py-4 pr-6 text-right">
                      <CongregacaoDialog
                        setores={setores}
                        congregacao={c}
                        trigger={
                          <Button variant="ghost" size="sm">
                            Editar
                          </Button>
                        }
                      />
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
