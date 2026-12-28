import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs"
import { createRequire } from "node:module"
import { createServer, type AddressInfo } from "node:net"
import path from "node:path"
import EmbeddedPostgres from "embedded-postgres"
import type { TestProject } from "vitest/node"
import { exigirBancoDeTeste } from "./helpers/ambiente"

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string
  }
}

const RAIZ = path.resolve(import.meta.dirname, "..")
const PASTA_PG = path.join(RAIZ, ".pgtest")
const UMA_HORA = 60 * 60 * 1000

function portaLivre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const servidor = createServer()
    servidor.once("error", reject)
    servidor.listen(0, "127.0.0.1", () => {
      const { port } = servidor.address() as AddressInfo
      servidor.close(() => resolve(port))
    })
  })
}

function processoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Apaga sobras de execuções interrompidas, sem tocar em outra que esteja rodando. */
function limparSobras() {
  for (const nome of readdirSync(PASTA_PG)) {
    const pasta = path.join(PASTA_PG, nome)
    const arquivoPid = path.join(pasta, "postmaster.pid")
    const emUso = existsSync(arquivoPid)
      ? processoVivo(Number(readFileSync(arquivoPid, "utf8").split("\n")[0]))
      : Date.now() - statSync(pasta).mtimeMs < UMA_HORA
    if (!emUso) rmSync(pasta, { recursive: true, force: true })
  }
}

async function subirPostgres() {
  mkdirSync(PASTA_PG, { recursive: true })
  limparSobras()

  const porta = await portaLivre()
  const pasta = path.join(PASTA_PG, `porta-${porta}`)
  const log: string[] = []
  const registrar = (mensagem: unknown) => void log.push(String(mensagem))
  const pg = new EmbeddedPostgres({
    databaseDir: pasta,
    port: porta,
    user: "teste",
    password: "teste",
    persistent: true, // a pasta é apagada em parar(), com novas tentativas
    // Mesma codificação em qualquer sistema; ILIKE entende acentos.
    initdbFlags: [
      "--encoding=UTF8",
      "--locale=C",
      "--locale-provider=builtin",
      "--builtin-locale=C.UTF-8",
    ],
    // Banco descartável: não precisa sobreviver a queda de energia.
    postgresFlags: ["-c", "fsync=off", "-c", "synchronous_commit=off"],
    onLog: registrar,
    onError: registrar,
  })

  async function parar() {
    await pg.stop()
    // No Windows os arquivos podem ficar presos por instantes após o fim do processo.
    rmSync(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }

  try {
    await pg.initialise()
    await pg.start()
    await pg.createDatabase("unistore_test")
  } catch (e) {
    await parar()
    throw new Error(`Postgres embutido não subiu.\n${log.join("")}`, { cause: e })
  }

  return {
    url: `postgresql://teste:teste@127.0.0.1:${porta}/unistore_test`,
    parar,
  }
}

function aplicarMigrations(url: string) {
  const prisma = createRequire(import.meta.url).resolve("prisma/build/index.js")
  try {
    execFileSync(process.execPath, [prisma, "migrate", "deploy"], {
      cwd: RAIZ,
      env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
      stdio: "pipe",
    })
  } catch (e) {
    const { stdout, stderr } = e as { stdout?: Buffer; stderr?: Buffer }
    throw new Error(`prisma migrate deploy falhou.\n${stdout ?? ""}${stderr ?? ""}`)
  }
}

export default async function setup(project: TestProject) {
  const externa = process.env.TEST_DATABASE_URL
  if (externa) exigirBancoDeTeste(externa)

  const embutido = externa ? null : await subirPostgres()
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
