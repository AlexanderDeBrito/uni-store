import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import path from "node:path"

export const RAIZ = path.resolve(import.meta.dirname, "../..")

/** `prisma migrate deploy` de verdade, na URL e com o schema informados. */
export function aplicarMigrations(
  url: string,
  schema = path.join(RAIZ, "prisma/schema.prisma")
) {
  const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js")
  try {
    execFileSync(
      process.execPath,
      [prisma, "migrate", "deploy", "--schema", schema],
      {
        cwd: RAIZ,
        env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
        stdio: "pipe",
      }
    )
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: Buffer; stderr?: Buffer }
    throw new Error(`prisma migrate deploy falhou.\n${stdout ?? ""}${stderr ?? ""}`)
  }
}
