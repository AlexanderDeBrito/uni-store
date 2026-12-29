import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PrismaClient } from "@prisma/client"
import { describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { salvarAdministrador } from "../prisma/salvar-administrador"
import {
  conferirAmbienteLocal,
  conferirReset,
  lerAdminDoAmbiente,
} from "../prisma/travas-seed"
import { exigirBancoDeTeste } from "./helpers/ambiente"
import { criarUsuario } from "./helpers/fabricas"
import { RAIZ, aplicarMigrations } from "./helpers/migrations"
import { fazerLogin } from "./helpers/sessao"

const SENHA = "TESTE-senha-nova"

describe("user:create", () => {
  it("cria administrador e registra na auditoria sem autor", async () => {
    await salvarAdministrador(db, { login: "Teste-Admin", senha: SENHA })

    const criado = await db.usuario.findUniqueOrThrow({
      where: { email: "teste-admin" },
      include: { auditoriasSofridas: true },
    })
    expect(criado).toMatchObject({ papel: "ADMIN", ativo: true })
    expect(criado.auditoriasSofridas).toMatchObject([
      { acao: "USUARIO_CRIADO", autorId: null },
    ])
    expect(await fazerLogin("teste-admin", SENHA)).toBe(true)
  })

  it("recupera quem já existe sem mudar nome nem papel", async () => {
    const antigo = await criarUsuario({ ativo: false, versaoSessao: 3 })
    await salvarAdministrador(db, { login: antigo.email, senha: SENHA })

    expect(
      await db.usuario.findUniqueOrThrow({
        where: { id: antigo.id },
        include: { auditoriasSofridas: true },
      })
    ).toMatchObject({
      nome: antigo.nome,
      papel: "OPERADOR",
      ativo: true,
      versaoSessao: 4,
      auditoriasSofridas: [
        { acao: "SENHA_REDEFINIDA", autorId: null, detalhe: { reativado: true } },
      ],
    })
    expect(await fazerLogin(antigo.email, SENHA)).toBe(true)
  })

  it("recusa senha curta", async () => {
    await expect(
      salvarAdministrador(db, { login: "teste", senha: "1234567" })
    ).rejects.toThrow("pelo menos 8")
    expect(await db.usuario.count()).toBe(0)
  })
})

describe("travas do seed", () => {
  it("exige credencial de administrador", () => {
    const email = "teste@example.test"
    expect(
      lerAdminDoAmbiente({ ADMIN_EMAIL: email, ADMIN_PASSWORD: SENHA })
    ).toEqual({ email, senha: SENHA })
    for (const env of [
      {},
      { ADMIN_EMAIL: email },
      { ADMIN_EMAIL: email, ADMIN_PASSWORD: " " },
      { ADMIN_EMAIL: "", ADMIN_PASSWORD: SENHA },
    ]) {
      expect(() => lerAdminDoAmbiente(env)).toThrow("ADMIN_EMAIL e ADMIN_PASSWORD")
    }
  })

  it("--reset só em banco local e fora de produção, salvo confirmação", () => {
    const local = "postgresql://u:s@localhost:5432/x"
    const remoto = "postgresql://u:s@banco.example.test:5432/x"
    expect(() => conferirReset([], { DATABASE_URL: local })).not.toThrow()
    for (const env of [
      { DATABASE_URL: remoto },
      { DATABASE_URL: local, NODE_ENV: "production" },
      {},
    ]) {
      expect(() => conferirReset(["--reset"], env)).toThrow("Reset recusado")
      expect(() => conferirReset(["--confirmo-apagar-tudo"], env)).not.toThrow()
    }
  })
})

it("dev:local recusa terminal apontado para banco de fora", () => {
  const local = "postgresql://u:s@localhost:5432/x"
  const remoto = "postgresql://u:s@banco.example.test:5432/x"
  expect(() => conferirAmbienteLocal({})).not.toThrow()
  expect(() => conferirAmbienteLocal({ DATABASE_URL: local })).not.toThrow()
  for (const env of [
    { DATABASE_URL: remoto },
    { DATABASE_URL: local, DIRECT_URL: remoto },
    { DATABASE_URL: "xpto" },
  ]) {
    expect(() => conferirAmbienteLocal(env)).toThrow("dev:local recusado")
  }
})

/**
 * Banco parado antes da migration `nome`, com os dados de `antes`; aplica a
 * migration e entrega o banco a `depois`.
 */
async function migrar(
  nome: string,
  antes: (banco: PrismaClient) => Promise<unknown>,
  depois: (banco: PrismaClient) => Promise<unknown>
) {
  // Banco à parte e de nome único. Não é removido no fim: some junto com o
  // Postgres embutido (ou com o contêiner do CI).
  const banco = `unistore_test_migracao_${Date.now()}`
  const url = new URL(exigirBancoDeTeste(process.env.DATABASE_URL))
  url.pathname = `/${banco}`
  await db.$executeRawUnsafe(`CREATE DATABASE "${banco}"`)

  const origem = path.join(RAIZ, "prisma")
  const pasta = mkdtempSync(path.join(tmpdir(), "unistore-migracao-"))
  const schema = path.join(pasta, "schema.prisma")
  const copiar = (item: string) =>
    cpSync(path.join(origem, item), path.join(pasta, item), { recursive: true })
  const outro = new PrismaClient({ datasourceUrl: url.href })
  try {
    copiar("schema.prisma")
    copiar("migrations/migration_lock.toml")
    readdirSync(path.join(origem, "migrations"))
      .filter((m) => /^\d/.test(m) && m < nome)
      .forEach((m) => copiar(`migrations/${m}`))
    aplicarMigrations(url.href, schema)
    await antes(outro)

    copiar(`migrations/${nome}`)
    aplicarMigrations(url.href, schema)
    await depois(outro)
  } finally {
    await outro.$disconnect()
    rmSync(pasta, { recursive: true, force: true })
  }
}

it("migration usuarios_papeis: quem existe vira ADMIN e os próximos nascem OPERADOR", async () => {
  await migrar(
    "20261228150000_usuarios_papeis",
    (banco) => banco.$executeRaw`
      INSERT INTO "Usuario" ("id", "nome", "email", "senhaHash")
      VALUES ('teste', 'TESTE Antigo', 'teste-antigo', 'TESTE')
    `,
    async (banco) => {
      expect(
        await banco.usuario.findUniqueOrThrow({ where: { id: "teste" } })
      ).toMatchObject({
        papel: "ADMIN",
        ativo: true,
        versaoSessao: 0,
        deveTrocarSenha: false,
        ultimoAcesso: null,
      })
      expect(
        await banco.usuario.create({
          data: { nome: "TESTE Novo", email: "teste-novo", senhaHash: "TESTE" },
        })
      ).toMatchObject({ papel: "OPERADOR" })
    }
  )
}, 60_000)

it("migration recebimentos: pedido antigo fica como estava e os itens ganham o preço dele", async () => {
  await migrar(
    "20261229180000_recebimentos",
    async (banco) => {
      await banco.$executeRaw`
        INSERT INTO "Modelo" ("id", "nome", "atualizadoEm") VALUES ('m', 'TESTE Modelo', now())
      `
      await banco.$executeRaw`
        INSERT INTO "PedidoProducao"
          ("id", "identificacao", "dataPedido", "dataPrevisaoEntrega", "precoPorPeca", "status", "atualizadoEm")
        VALUES ('a', 'TESTE A', now(), now(), 2000, 'RECEBIDO_PARCIAL', now()),
               ('b', 'TESTE B', now(), now(), 3500, 'ENCOMENDADO', now())
      `
      await banco.$executeRaw`
        INSERT INTO "PedidoProducaoItem"
          ("id", "pedidoId", "modeloId", "cor", "tamanho", "quantidadePedida", "quantidadeRecebida")
        VALUES ('a1', 'a', 'm', 'Preta', 'M', 10, 4), ('b1', 'b', 'm', 'Preta', 'G', 5, 0)
      `
    },
    async (banco) => {
      expect(
        await banco.pedidoProducao.findMany({
          include: { itens: true, recebimentos: true },
          orderBy: { id: "asc" },
        })
      ).toMatchObject([
        {
          status: "RECEBIDO_PARCIAL",
          precoPorPeca: 2000,
          criadoPorId: null,
          recebimentos: [],
          itens: [{ precoUnitario: 2000, quantidadePedida: 10, quantidadeRecebida: 4 }],
        },
        {
          status: "ENCOMENDADO",
          precoPorPeca: 3500,
          itens: [{ precoUnitario: 3500, quantidadeRecebida: 0 }],
        },
      ])
    }
  )
}, 60_000)
