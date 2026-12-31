import path from "node:path"
import type { TestProject } from "vitest/node"
import { subirPostgres } from "../scripts/postgres-embutido"
import { exigirBancoDeTeste } from "./helpers/ambiente"
import { RAIZ, aplicarMigrations } from "./helpers/migrations"

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string
  }
}

export default async function setup(project: TestProject) {
  const externa = process.env.TEST_DATABASE_URL
  if (externa) exigirBancoDeTeste(externa)

  const embutido = externa
    ? null
    : await subirPostgres(path.join(RAIZ, ".pgtest"), "unistore_test")
  try {
    const url = exigirBancoDeTeste(externa || embutido?.url)
    aplicarMigrations(url)
    project.provide("databaseUrl", url)
  } catch (e) {
    await embutido?.parar()
    throw e
  }

  return () => embutido?.parar()
}
