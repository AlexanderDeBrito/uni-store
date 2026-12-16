/**
 * Cria um usuário de acesso ao painel — ou troca a senha, se ele já existir.
 *
 *   npm run user:create -- <login> <senha> [nome]
 *
 * <login> pode ser um e-mail ou um nome de usuário simples (ex.: brito).
 * Exemplo: npm run user:create -- brito 'SenhaForte!2026' Brito
 */
import { PrismaClient } from "@prisma/client"
import { hash } from "bcryptjs"

const db = new PrismaClient()

async function main() {
  const [loginBruto, senha, nomeArg] = process.argv.slice(2)
  if (!loginBruto || !senha) {
    console.error("Uso: npm run user:create -- <login> <senha> [nome]")
    process.exit(1)
  }

  const login = loginBruto.trim().toLowerCase()
  const nome = nomeArg?.trim() || loginBruto.trim()
  if (senha.length < 8) {
    console.error("A senha precisa ter pelo menos 8 caracteres.")
    process.exit(1)
  }

  const senhaHash = await hash(senha, 10)
  const existente = await db.usuario.findFirst({
    where: { email: { equals: login, mode: "insensitive" } },
  })

  if (existente) {
    await db.usuario.update({
      where: { id: existente.id },
      data: { senhaHash, nome },
    })
    console.log(`Senha atualizada para o usuário "${existente.email}".`)
  } else {
    await db.usuario.create({ data: { nome, email: login, senhaHash } })
    console.log(`Usuário "${login}" criado.`)
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
