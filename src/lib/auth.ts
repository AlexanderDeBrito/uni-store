import { cache } from "react"
import NextAuth from "next-auth"
import Credentials from "next-auth/providers/credentials"
import { redirect } from "next/navigation"
import { autenticar } from "@/lib/autenticacao"
import { db } from "@/lib/db"
import { pode, type Permissao } from "@/lib/permissoes"

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      // O campo "email" guarda o identificador de login: pode ser um e-mail ou
      // um nome de usuário simples.
      credentials: {
        email: { label: "E-mail ou usuário", type: "text" },
        senha: { label: "Senha", type: "password" },
      },
      authorize: (credenciais, request) =>
        autenticar(credenciais, request.headers),
    }),
  ],
  callbacks: {
    // O token só diz QUEM é e de qual versão de sessão. Papel e situação são
    // lidos do banco a cada requisição, para revogar valer na hora.
    jwt({ token, user }) {
      if (user) {
        token.id = user.id
        token.versaoSessao = user.versaoSessao
      }
      return token
    },
    session({ session, token }) {
      if (typeof token.id === "string") session.user.id = token.id
      if (typeof token.versaoSessao === "number") {
        session.user.versaoSessao = token.versaoSessao
      }
      return session
    },
  },
})

/**
 * Usuário interno da requisição, lido do banco (uma vez por renderização).
 * Null quando não há sessão, o usuário não existe, está inativo ou a sessão é
 * de uma versão anterior.
 */
export const obterUsuarioAtual = cache(async () => {
  const sessao = await auth()
  if (!sessao?.user?.id) return null

  const usuario = await db.usuario.findUnique({
    where: { id: sessao.user.id },
    select: {
      id: true,
      nome: true,
      email: true,
      papel: true,
      ativo: true,
      versaoSessao: true,
      deveTrocarSenha: true,
      onboardingConcluidoEm: true,
      onboardingPuladoEm: true,
    },
  })
  if (!usuario?.ativo) return null
  if (usuario.versaoSessao !== sessao.user.versaoSessao) return null
  return usuario
})

export type UsuarioAtual = NonNullable<
  Awaited<ReturnType<typeof obterUsuarioAtual>>
>

/**
 * Barreira das PÁGINAS: devolve o usuário ou redireciona. Quem está com senha
 * provisória só sai daqui para /trocar-senha.
 */
export async function exigir(permissao: Permissao): Promise<UsuarioAtual> {
  const usuario = await obterUsuarioAtual()
  if (!usuario) redirect("/login")
  if (usuario.deveTrocarSenha) redirect("/trocar-senha")
  if (!pode(usuario.papel, permissao)) {
    // O painel é o destino de quem não pode: mandar de volta seria um laço.
    if (permissao === "dashboard.ver") {
      throw new Error(`O papel ${usuario.papel} não tem acesso ao painel.`)
    }
    redirect("/dashboard")
  }
  return usuario
}

/**
 * Única exceção à troca obrigatória: a página /trocar-senha e a action dela.
 * Só passa quem está com a troca pendente.
 */
export async function exigirTrocaPendente(): Promise<UsuarioAtual> {
  const usuario = await obterUsuarioAtual()
  if (!usuario) redirect("/login")
  if (!usuario.deveTrocarSenha) redirect("/dashboard")
  return usuario
}

export const SEM_PERMISSAO = "Você não tem permissão para fazer isso."
export const TROCA_PENDENTE = "Troque a senha provisória antes de continuar."

/**
 * Barreira das SERVER ACTIONS. Sem usuário válido, redireciona a /login; sem a
 * permissão ou com a senha provisória pendente, devolve o erro no formato das actions (`{ ok: false, message }`).
 * Sempre a primeira linha da action, fora de qualquer try:
 *
 *   const acesso = await exigirNaAction("vendas.criar")
 *   if (!acesso.ok) return acesso
 */
export async function exigirNaAction(
  permissao: Permissao
): Promise<{ ok: true; usuario: UsuarioAtual } | { ok: false; message: string }> {
  const usuario = await obterUsuarioAtual()
  if (!usuario) redirect("/login")
  if (usuario.deveTrocarSenha) return { ok: false, message: TROCA_PENDENTE }
  if (!pode(usuario.papel, permissao)) {
    return { ok: false, message: SEM_PERMISSAO }
  }
  return { ok: true, usuario }
}
