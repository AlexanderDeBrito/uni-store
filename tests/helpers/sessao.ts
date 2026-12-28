import type { Session } from "next-auth"
import { redirect } from "./navegacao"

/**
 * Substitui "@/lib/auth" nos testes (ver tests/setup.ts).
 *
 * `requireAuth` aqui é uma CÓPIA da regra de src/lib/auth.ts: os testes provam
 * que cada action a chama, não que a original está certa. Mudou lá, mude aqui.
 */
export type UsuarioDeSessao = {
  id: string
  nome: string
  email: string
  // Próxima fase: ainda não existem em Usuario; seguem para session.user.
  papel?: "ADMIN" | "OPERADOR"
  ativo?: boolean
}

let sessaoAtual: Session | null = null

export function comoUsuario({ id, nome, email, papel, ativo }: UsuarioDeSessao) {
  const user = {
    id,
    name: nome,
    email,
    ...(papel !== undefined && { papel }),
    ...(ativo !== undefined && { ativo }),
  }
  sessaoAtual = {
    user,
    expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  }
}

export function semSessao() {
  sessaoAtual = null
}

export async function auth(): Promise<Session | null> {
  return sessaoAtual
}

export async function requireAuth(): Promise<Session> {
  const session = await auth()
  if (!session?.user) redirect("/login")
  return session
}
