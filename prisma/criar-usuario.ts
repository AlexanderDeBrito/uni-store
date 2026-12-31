/**
 * Cria um administrador ou recupera o acesso de quem já existe: a senha digitada
 * vira provisória (o sistema pede outra no primeiro acesso), o acesso é reativado
 * e as sessões abertas caem. Roda no servidor.
 *
 *   npm run user:create -- <login> [nome]
 *
 * A senha é pedida no terminal, sem aparecer, ou lida de um pipe. Nunca vai por
 * argumento: ficaria no histórico do shell e na lista de processos.
 *
 * <login> pode ser um e-mail ou um nome de usuário simples.
 */
import { PrismaClient } from "@prisma/client"
import { salvarAdministrador } from "./salvar-administrador"

const USO = 'Uso: npm run user:create -- <login> ["Nome Completo"]'

/** Lê uma linha do terminal sem mostrar o que é digitado. */
function perguntarSemEco(pergunta: string): Promise<string> {
  const { stdin, stdout } = process
  stdout.write(pergunta)
  stdin.setRawMode(true)
  stdin.setEncoding("utf8")
  stdin.resume()

  return new Promise((resolve, reject) => {
    let texto = ""
    const terminar = (concluir: () => void) => {
      stdin.off("data", aoDigitar)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write("\n")
      concluir()
    }
    function aoDigitar(bloco: string) {
      for (const tecla of bloco) {
        if (tecla === "\r" || tecla === "\n") {
          return terminar(() => resolve(texto))
        }
        if (tecla === "\u0003" || tecla === "\u0004") {
          return terminar(() => reject(new Error("Cancelado.")))
        }
        if (tecla === "\u007f" || tecla === "\b") texto = texto.slice(0, -1)
        else if (tecla >= " ") texto += tecla
      }
    }
    stdin.on("data", aoDigitar)
  })
}

async function lerSenha(): Promise<string> {
  if (process.stdin.isTTY) {
    const senha = await perguntarSemEco("Senha (não aparece ao digitar): ")
    if ((await perguntarSemEco("Repita a senha: ")) !== senha) {
      throw new Error("As senhas não conferem.")
    }
    return senha
  }
  const blocos: Buffer[] = []
  for await (const bloco of process.stdin) blocos.push(Buffer.from(bloco))
  return Buffer.concat(blocos).toString("utf8").split(/\r?\n/)[0]
}

async function main() {
  const [login, nome, ...sobra] = process.argv.slice(2)
  if (!login?.trim() || sobra.length > 0) {
    throw new Error(
      `${USO}\nA senha não vai mais por argumento: ela é pedida em seguida.`
    )
  }

  const senha = await lerSenha()
  const db = new PrismaClient()
  try {
    const { criado, login: salvo, papel } = await salvarAdministrador(db, {
      login,
      nome,
      senha,
    })
    console.log(
      criado
        ? `Administrador "${salvo}" criado.`
        : `Senha provisória gravada e acesso reativado para "${salvo}" (papel: ${papel}, que não muda). O sistema pede uma senha nova no primeiro acesso.`
    )
  } finally {
    await db.$disconnect()
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
