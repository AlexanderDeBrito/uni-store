import { db } from "@/lib/db"
import { exigirBancoDeTeste } from "./ambiente"

/** Esvazia todas as tabelas, menos o histórico de migrations. */
export async function limparBanco() {
  exigirBancoDeTeste(process.env.DATABASE_URL)

  const tabelas = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename::text FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `
  if (tabelas.length === 0) return
  const nomes = tabelas.map((t) => `"public"."${t.tablename}"`).join(", ")
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${nomes} RESTART IDENTITY CASCADE`)
}
