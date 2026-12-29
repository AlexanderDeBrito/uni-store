/**
 * Sistema completo na máquina, sem tocar em banco nenhum de verdade:
 *
 *   npm run dev:local
 *
 * Sobe um Postgres descartável, aplica as migrations, cria dados fictícios e
 * abre o Next em http://localhost:3210. Logins e senhas do momento ficam em
 * .dev-local/credenciais.txt. Ctrl+C encerra tudo.
 *
 * O link do líder aceita o login de teste no lugar do Google, e os e-mails são
 * gravados em .dev-local/emails em vez de enviados.
 */
import { spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { conferirAmbienteLocal } from "../prisma/travas-seed"
import { RAIZ, aplicarMigrations } from "../tests/helpers/migrations"
import { subirPostgres } from "./postgres-embutido"

const PORTA = "3210"
const PASTA = path.join(RAIZ, ".dev-local")
const CREDENCIAIS = path.join(PASTA, "credenciais.txt")
const EMAILS = path.join(PASTA, "emails")
const DIA = 24 * 60 * 60 * 1000

async function semear(): Promise<string> {
  // Import tardio: o PrismaClient lê a DATABASE_URL ao ser carregado.
  const { db } = await import("@/lib/db")
  const { gerarHash, gerarSenhaProvisoria } = await import("@/lib/senha")
  const { gerarProtocolo } = await import("@/lib/solicitacoes")
  const fabricas = await import("../tests/helpers/fabricas")

  const linhas: string[] = []
  const criarLogin = async (
    nome: string,
    email: string,
    papel: "ADMIN" | "OPERADOR"
  ) => {
    const senha = gerarSenhaProvisoria()
    linhas.push(`${papel}\n  login: ${email}\n  senha: ${senha}\n`)
    return db.usuario.create({
      data: { nome, email, papel, senhaHash: await gerarHash(senha) },
    })
  }

  const admin = await criarLogin("TESTE Administrador", "teste-admin", "ADMIN")
  await criarLogin("TESTE Operador", "teste-operador", "OPERADOR")
  // Cada congregação vem com um setor próprio.
  const congregacoes = [
    await fabricas.criarCongregacao(),
    await fabricas.criarCongregacao(),
  ]
  const produto = await fabricas.criarProduto({
    usuarioId: admin.id,
    variacoes: [
      { cor: "Preta", tamanho: "M", quantidade: 10 },
      { cor: "Branca", tamanho: "G", quantidade: 5 },
    ],
  })
  const evento = await fabricas.criarEvento(
    produto.variacoes.map((v) => v.id),
    {
      status: "ATIVO",
      reservaPublicada: true,
      prazoReserva: new Date(Date.now() + 15 * DIA),
      reservaMaxPecas: 3,
      reservaExpiraHoras: 48,
      pedidoPublicado: true,
      pedidoAbreEm: new Date(Date.now() - DIA),
      pedidoFechaEm: new Date(Date.now() + 30 * DIA),
    }
  )
  const [preta, branca] = produto.variacoes
  const criarSolicitacao = (
    n: number,
    status: "ABERTA" | "APROVADA" | "ATENDIDA",
    itens: { variacaoId: string; quantidade: number }[]
  ) => {
    const criadoEm = new Date(Date.now() - (4 - n) * DIA)
    const entregue = status === "ATENDIDA"
    return db.$transaction(async (tx) =>
      tx.solicitacao.create({
        data: {
          codigo: await gerarProtocolo(tx),
          eventoId: evento.id,
          congregacaoId: congregacoes[n % 2].id,
          liderNome: `TESTE Líder Seed ${n}`,
          googleSub: `teste-seed-${n}`,
          solicitanteNome: `TESTE Líder Seed ${n}`,
          solicitanteEmail: `teste-seed-${n}@exemplo.test`,
          formaPagamento: "PIX",
          status,
          criadoEm,
          aprovadoEm: status === "ABERTA" ? null : criadoEm,
          entregueEm: entregue ? new Date() : null,
          itens: {
            create: itens.map((item, i) => ({
              ...item,
              pessoaNome: `TESTE Pessoa ${n}.${i + 1}`,
              precoUnitario: produto.precoVenda,
              quantidadeEntregue: entregue ? item.quantidade : null,
            })),
          },
          historico: {
            create: {
              autor: "SISTEMA",
              descricao: "TESTE Criada pelo dev:local",
              statusPara: status,
            },
          },
        },
      })
    )
  }
  await criarSolicitacao(1, "ATENDIDA", [{ variacaoId: preta.id, quantidade: 2 }])
  await criarSolicitacao(2, "APROVADA", [
    { variacaoId: preta.id, quantidade: 4 },
    { variacaoId: branca.id, quantidade: 1 },
  ])
  await criarSolicitacao(3, "ABERTA", [{ variacaoId: branca.id, quantidade: 6 }])

  linhas.push(
    `RESERVA DE EVENTO (sem senha)\n  http://localhost:${PORTA}/r/${evento.slug}\n`,
    `PEDIDO DO LÍDER (sem senha)\n  http://localhost:${PORTA}/solicitacao/${evento.slug}\n`
  )
  await db.$disconnect()
  return linhas.join("\n")
}

async function main() {
  conferirAmbienteLocal(process.env)

  let next: ChildProcess | undefined
  let encerrando = false
  console.log("Subindo o banco local…")
  const postgres = await subirPostgres(path.join(PASTA, "pg"), "unistore_dev_local")

  async function encerrar(codigo: number) {
    if (encerrando) return
    encerrando = true
    rmSync(CREDENCIAIS, { force: true })
    next?.kill()
    await postgres.parar()
    process.exitCode = codigo
  }
  process.on("SIGINT", () => void encerrar(0))
  process.on("SIGTERM", () => void encerrar(0))

  try {
    // O que já está no ambiente vence o .env: vazio desliga o Supabase, para o
    // upload nunca cair no armazenamento de verdade.
    Object.assign(process.env, {
      DATABASE_URL: postgres.url,
      DIRECT_URL: postgres.url,
      AUTH_SECRET: randomBytes(32).toString("base64url"),
      AUTH_URL: `http://localhost:${PORTA}`,
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      STORAGE_DIR: path.join(PASTA, "arquivos"),
      // Nada sai desta máquina: sem Google e sem servidor de e-mail.
      GOOGLE_CLIENT_ID: "",
      PEDIDO_LOGIN_SIMULADO: "1",
      EMAIL_MODO: "arquivo",
    })
    rmSync(EMAILS, { recursive: true, force: true })
    aplicarMigrations(postgres.url)
    const credenciais = await semear()
    mkdirSync(PASTA, { recursive: true })
    writeFileSync(CREDENCIAIS, credenciais, { mode: 0o600 })
    console.log(`Logins e senhas de teste: ${CREDENCIAIS}`)
    console.log(`E-mails que seriam enviados: ${EMAILS}`)

    const require = createRequire(path.join(RAIZ, "package.json"))
    next = spawn(
      process.execPath,
      [require.resolve("next/dist/bin/next"), "dev", "--port", PORTA, "--hostname", "localhost"],
      { cwd: RAIZ, stdio: "inherit", env: process.env }
    )
    next.on("exit", (codigo) => void encerrar(codigo ?? 0))
  } catch (e) {
    console.error(e instanceof Error ? e.message : e)
    await encerrar(1)
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exitCode = 1
})
