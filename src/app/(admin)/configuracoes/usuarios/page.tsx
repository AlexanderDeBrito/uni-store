import { Plus, UserRound } from "lucide-react"
import type { Prisma } from "@prisma/client"
import { exigir } from "@/lib/auth"
import { PAPEIS } from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { Button } from "@/components/ui/button"
import { NadaNoFiltro } from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { AcoesUsuario } from "./acoes-usuario"
import { FiltrosUsuarios } from "./filtros-usuarios"
import { UsuarioDialog } from "./usuario-dialog"

export const metadata = { title: "Usuários e acessos — UNI STORE" }

export default async function UsuariosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id: usuarioAtualId } = await exigir("usuarios.gerenciar")
  const { q, papel, status } = await searchParams

  // Valor que não existe no filtro é ignorado.
  const busca = typeof q === "string" ? q.trim() : ""
  const where: Prisma.UsuarioWhereInput = {
    ...(busca && {
      OR: [
        { nome: { contains: busca, mode: "insensitive" } },
        { email: { contains: busca, mode: "insensitive" } },
      ],
    }),
    ...((papel === "ADMIN" || papel === "OPERADOR") && { papel }),
    ...((status === "ativo" || status === "revogado") && {
      ativo: status === "ativo",
    }),
  }
  const usuarios = await db.usuario.findMany({
    where,
    select: {
      id: true,
      nome: true,
      email: true,
      papel: true,
      ativo: true,
      ultimoAcesso: true,
    },
    orderBy: [{ nome: "asc" }, { id: "asc" }],
  })

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Configurações"
        titulo="Usuários e acessos"
        subtitulo="Quem entra no sistema e o que cada pessoa pode fazer"
        acao={
          <UsuarioDialog
            trigger={
              <Button className="rounded-xl">
                <Plus className="size-4" /> Novo usuário
              </Button>
            }
          />
        }
      />

      <FiltrosUsuarios />

      {usuarios.length === 0 ? (
        <NadaNoFiltro icone={UserRound} titulo="Nenhum usuário neste filtro" />
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th-label pl-6">Nome</th>
                  <th className="th-label hidden xl:table-cell">
                    E-mail ou usuário
                  </th>
                  <th className="th-label">Papel</th>
                  <th className="th-label">Status</th>
                  <th className="th-label">Último acesso</th>
                  <th className="th-label pr-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {usuarios.map(({ ultimoAcesso, ...u }) => (
                  <tr
                    key={u.id}
                    className="transition-colors hover:bg-superficie-2/60"
                  >
                    <td className="px-4 py-4 pl-6">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                          <UserRound className="size-4 text-texto-fraco" />
                        </span>
                        <span className="min-w-0 text-sm font-medium text-texto-forte">
                          {u.nome}
                          {u.id === usuarioAtualId && (
                            <span className="font-normal text-texto-tenue">
                              {" "}
                              (você)
                            </span>
                          )}
                          <span className="block text-xs font-normal break-all text-texto-fraco xl:hidden">
                            {u.email}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="hidden px-4 py-4 text-sm text-texto-medio xl:table-cell">
                      {u.email}
                    </td>
                    <td className="px-4 py-4 text-sm text-texto-medio">
                      {PAPEIS[u.papel]}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          u.ativo
                            ? "bg-neutral-900 text-white"
                            : "bg-muted text-texto-tenue"
                        }`}
                      >
                        {u.ativo ? "Ativo" : "Revogado"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-sm whitespace-nowrap text-texto-fraco">
                      {ultimoAcesso ? formatarDataHora(ultimoAcesso) : "Nunca"}
                    </td>
                    <td className="px-4 py-4 pr-6">
                      <AcoesUsuario usuario={u} ehVoce={u.id === usuarioAtualId} />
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
