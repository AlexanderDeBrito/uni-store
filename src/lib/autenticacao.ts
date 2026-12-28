import { randomUUID } from "node:crypto"
import { compare, hash } from "bcryptjs"
import { db } from "@/lib/db"
import {
  LIMITE_LOGIN,
  LIMITE_LOGIN_IP,
  chaveLimite,
  consumirTentativa,
  devolverTentativa,
  limparTentativasAntigas,
  obterIp,
  zerarTentativas,
} from "@/lib/limite-tentativas"
import { buscarUsuarioPorLogin } from "@/lib/usuarios"

export type UsuarioAutenticado = {
  id: string
  name: string
  email: string
  versaoSessao: number
}

// Comparado quando o login não existe, para a resposta demorar o mesmo tanto e
// não revelar quais logins são reais. Mesmo custo (10) das senhas gravadas.
const hashFicticio = hash(randomUUID(), 10)

/**
 * Confere login e senha. Roda dentro do `authorize` do Auth.js, então vale para
 * o formulário e para quem chamar /api/auth direto. Devolve null em qualquer
 * recusa, sem dizer o motivo.
 */
export async function autenticar(
  credenciais: Partial<Record<"email" | "senha", unknown>>,
  cabecalhos: Headers
): Promise<UsuarioAutenticado | null> {
  const { email, senha } = credenciais
  if (typeof email !== "string" || typeof senha !== "string") return null
  const login = email.trim()
  if (!login || !senha) return null

  const chaveIp = chaveLimite("login-ip", obterIp(cabecalhos))
  const chaveLogin = chaveLimite("login", login.toLowerCase())
  if (!(await consumirTentativa(chaveIp, LIMITE_LOGIN_IP))) return null
  if (!(await consumirTentativa(chaveLogin, LIMITE_LOGIN))) return null

  const usuario = await buscarUsuarioPorLogin(db, login)
  const senhaConfere = await compare(
    senha,
    usuario?.senhaHash ?? (await hashFicticio)
  )
  if (!usuario || !senhaConfere || !usuario.ativo) return null

  await zerarTentativas(chaveLogin)
  await devolverTentativa(chaveIp, LIMITE_LOGIN_IP)
  await limparTentativasAntigas()
  await db.usuario.update({
    where: { id: usuario.id },
    data: { ultimoAcesso: new Date() },
  })

  return {
    id: usuario.id,
    name: usuario.nome,
    email: usuario.email,
    versaoSessao: usuario.versaoSessao,
  }
}
