import type { PapelUsuario, PrismaClient } from "@prisma/client"
import { hash } from "bcryptjs"
import { chaveLimite } from "../src/lib/limite-tentativas"
import { buscarUsuarioPorLogin } from "../src/lib/usuarios"

export const SENHA_MINIMA = 8

/**
 * Cria um administrador ou recupera o acesso de quem já existe: põe uma senha
 * provisória (trocada no primeiro acesso), reativa, derruba as sessões abertas e
 * tira o bloqueio por tentativas. O papel de quem já existe NÃO muda.
 */
export async function salvarAdministrador(
  db: PrismaClient,
  dados: { login: string; senha: string; nome?: string }
): Promise<{ criado: boolean; login: string; papel: PapelUsuario }> {
  const login = dados.login.trim().toLowerCase()
  const nome = dados.nome?.trim()
  if (!login) throw new Error("Informe o login.")
  if (dados.senha.length < SENHA_MINIMA) {
    throw new Error(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`)
  }

  const senhaHash = await hash(dados.senha, 10)
  const existente = await buscarUsuarioPorLogin(db, login)

  // autorId fica nulo: quem agiu foi o script no servidor, não um usuário.
  if (!existente) {
    const novo = await db.usuario.create({
      data: {
        nome: nome || dados.login.trim(),
        email: login,
        senhaHash,
        papel: "ADMIN",
        auditoriasSofridas: { create: { acao: "USUARIO_CRIADO" } },
      },
    })
    return { criado: true, login: novo.email, papel: novo.papel }
  }

  const atualizado = await db.usuario.update({
    where: { id: existente.id },
    data: {
      senhaHash,
      ...(nome && { nome }),
      ativo: true,
      deveTrocarSenha: true,
      versaoSessao: { increment: 1 },
      auditoriasSofridas: {
        create: {
          acao: "SENHA_REDEFINIDA",
          detalhe: { reativado: !existente.ativo },
        },
      },
    },
  })
  // Quem esqueceu a senha costuma chegar aqui já bloqueado por errar demais.
  await db.limiteTentativa.deleteMany({
    where: { chave: chaveLimite("login", atualizado.email.toLowerCase()) },
  })
  return { criado: false, login: atualizado.email, papel: atualizado.papel }
}
