// Seed oficial do UNI STORE.
//
//   npm run db:seed    → garante admin + setores + congregações (não apaga nada)
//   npm run db:reset   → ZERA o banco e semeia do zero (só em banco local; ver
//                        travas-seed.ts)
//
// Exige ADMIN_EMAIL e ADMIN_PASSWORD no ambiente: não há credencial padrão.
//
// A base de congregações/líderes vem da planilha oficial do movimento; ver
// prisma/dados/congregacoes.ts.

import { PrismaClient } from "@prisma/client"
import { hash } from "bcryptjs"
import { CONGREGACOES, SETORES } from "./dados/congregacoes"
import { conferirReset, lerAdminDoAmbiente } from "./travas-seed"

const db = new PrismaClient()

const RESET = process.argv.includes("--reset")

/** Nome do setor a partir do número da planilha. Zero à esquerda para que a
 *  ordenação alfabética usada nas telas coincida com a numérica. */
function nomeSetor(numero: number) {
  return `Setor ${String(numero).padStart(2, "0")}`
}

/**
 * Apaga todos os dados. Usa TRUNCATE ... CASCADE em todas as tabelas do schema
 * public de uma vez, então a ordem das FKs não importa e nenhuma tabela nova
 * passa despercebida no futuro. `_prisma_migrations` fica de fora: o histórico
 * de migrações não é dado da aplicação.
 */
async function zerar() {
  const tabelas = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `
  if (tabelas.length === 0) {
    console.log("Nenhuma tabela encontrada — o banco já está vazio.")
    return
  }

  const lista = tabelas.map((t) => `"public"."${t.tablename}"`).join(", ")
  await db.$executeRawUnsafe(`TRUNCATE TABLE ${lista} RESTART IDENTITY CASCADE`)
  console.log(`Banco zerado — ${tabelas.length} tabelas truncadas.`)
}

async function semearAdmin({ email, senha }: { email: string; senha: string }) {
  await db.usuario.upsert({
    where: { email },
    update: {},
    create: {
      nome: "Administrador",
      email,
      senhaHash: await hash(senha, 10),
      papel: "ADMIN",
    },
  })
  console.log(`Admin garantido: ${email}`)
}

async function semearOrganizacao() {
  // Setores primeiro: as congregações dependem deles.
  const idPorNumero = new Map<number, string>()
  for (const numero of SETORES) {
    const nome = nomeSetor(numero)
    const setor = await db.setor.upsert({
      where: { nome },
      update: {},
      create: { nome },
    })
    idPorNumero.set(numero, setor.id)
  }
  console.log(`${SETORES.length} setores garantidos.`)

  let semLider = 0
  for (const c of CONGREGACOES) {
    const setorId = idPorNumero.get(c.setor)
    if (!setorId) throw new Error(`Setor ${c.setor} não foi criado.`)
    if (!c.lider) semLider++

    await db.congregacao.upsert({
      where: { nome_setorId: { nome: c.nome, setorId } },
      // Reexecutar o seed não sobrescreve um líder já ajustado na tela.
      update: {},
      create: { nome: c.nome, setorId, lider: c.lider },
    })
  }
  console.log(
    `${CONGREGACOES.length} congregações garantidas ` +
      `(${CONGREGACOES.length - semLider} com líder, ${semLider} a definir).`
  )
}

async function main() {
  // Tudo que pode recusar vem antes de apagar qualquer coisa.
  const admin = lerAdminDoAmbiente(process.env)
  if (RESET) {
    conferirReset(process.argv, process.env)
    console.log("--reset: apagando TODOS os dados da aplicação...")
    await zerar()
  }
  await semearAdmin(admin)
  await semearOrganizacao()
  console.log("Seed concluído.")
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
