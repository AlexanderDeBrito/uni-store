import type { NextAuthConfig, Session, User } from "next-auth"
import { redirect } from "./navegacao"

/**
 * Substitui o pacote "next-auth" nos testes (ver tests/setup.ts): só a leitura
 * do cookie é de mentira. `obterUsuarioAtual`, `exigir`, `exigirNaAction` e o
 * `authorize` que rodam são os de src/lib, contra o banco de teste.
 */
let sessaoAtual: Session | null = null
let configuracao: NextAuthConfig | null = null

export class AuthError extends Error {}

/** Sessão já aberta, como a de um token emitido antes para este usuário. */
export function comoUsuario(usuario: {
  id: string
  nome: string
  email: string
  versaoSessao: number
}) {
  const { id, nome, email, versaoSessao } = usuario
  sessaoAtual = {
    user: { id, name: nome, email, versaoSessao },
    expires: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  }
}

export function semSessao() {
  sessaoAtual = null
}

type Authorize = (
  credenciais: Record<string, unknown>,
  request: Request
) => Promise<User | null>

/**
 * Login pelo caminho do Auth.js: authorize → callback jwt → callback session,
 * todos os da configuração real. Diz se entrou e, se sim, abre a sessão.
 */
export async function fazerLogin(
  email: string,
  senha: string,
  ip = "203.0.113.1"
): Promise<boolean> {
  await import("@/lib/auth")
  if (!configuracao) throw new Error("NextAuth não foi configurado.")

  const provedor = configuracao.providers[0] as unknown as {
    options: { authorize: Authorize }
  }
  const user = await provedor.options.authorize(
    { email, senha },
    new Request("http://localhost/api/auth/callback/credentials", {
      method: "POST",
      headers: { "x-forwarded-for": ip },
    })
  )
  if (!user) return false

  const { jwt, session } = configuracao.callbacks ?? {}
  if (!jwt || !session) throw new Error("Callbacks do Auth.js ausentes.")
  const token = await jwt({ token: {}, user } as Parameters<typeof jwt>[0])
  sessaoAtual = (await session({
    session: { user: {}, expires: "" },
    token,
  } as unknown as Parameters<typeof session>[0])) as Session
  return true
}

export default function NextAuth(config: NextAuthConfig) {
  configuracao = config
  return {
    handlers: {},
    auth: async () => sessaoAtual,
    signIn: async (
      _provedor: string,
      dados: { email: string; senha: string; redirectTo: string }
    ) => {
      if (!(await fazerLogin(dados.email, dados.senha))) throw new AuthError()
      redirect(dados.redirectTo)
    },
    signOut: async ({ redirectTo }: { redirectTo: string }) => {
      semSessao()
      redirect(redirectTo)
    },
  }
}
