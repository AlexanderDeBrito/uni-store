import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs"
import { rm } from "node:fs/promises"
import { createServer, type AddressInfo } from "node:net"
import path from "node:path"
import EmbeddedPostgres from "embedded-postgres"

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

/**
 * No Windows os arquivos podem ficar presos por instantes após o fim do
 * processo. Se não der, tudo bem: a próxima execução limpa. A versão síncrona
 * travaria o processo durante a espera.
 */
async function apagarPasta(pasta: string) {
  await rm(pasta, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  }).catch(() => undefined)
}

/** Apaga sobras de execuções interrompidas, sem tocar em outra que esteja rodando. */
async function limparSobras(raiz: string) {
  for (const nome of readdirSync(raiz)) {
    const pasta = path.join(raiz, nome)
    const arquivoPid = path.join(pasta, "postmaster.pid")
    const emUso = existsSync(arquivoPid)
      ? processoVivo(Number(readFileSync(arquivoPid, "utf8").split("\n")[0]))
      : Date.now() - statSync(pasta).mtimeMs < UMA_HORA
    if (!emUso) await apagarPasta(pasta)
  }
}

/** Postgres descartável, numa porta livre e numa pasta própria dentro de `raiz`. */
export async function subirPostgres(raiz: string, banco: string) {
  mkdirSync(raiz, { recursive: true })
  await limparSobras(raiz)

  const porta = await portaLivre()
  const pasta = path.join(raiz, `porta-${porta}`)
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
    await apagarPasta(pasta)
  }

  try {
    await pg.initialise()
    await pg.start()
    await pg.createDatabase(banco)
  } catch (e) {
    await parar()
    throw new Error(`Postgres embutido não subiu.\n${log.join("")}`, { cause: e })
  }

  return {
    url: `postgresql://teste:teste@127.0.0.1:${porta}/${banco}`,
    parar,
  }
}
