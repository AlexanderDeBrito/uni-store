import type { Prisma, Usuario } from "@prisma/client"

/**
 * Usuário pelo login, sem diferenciar maiúsculas.
 *
 * Não usa `mode: "insensitive"` do Prisma: ele vira ILIKE, em que "%" e "_" são
 * curingas — "b%" acharia "brito" e cada variação teria seu próprio limite de
 * tentativas.
 */
export async function buscarUsuarioPorLogin(
  db: Prisma.TransactionClient,
  login: string
): Promise<Usuario | null> {
  const [achado] = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Usuario"
    WHERE lower("email") = lower(${login.trim()})
    ORDER BY "criadoEm" LIMIT 1
  `
  return achado ? db.usuario.findUnique({ where: { id: achado.id } }) : null
}
