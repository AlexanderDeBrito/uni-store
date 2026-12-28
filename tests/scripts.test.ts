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

describe("migration usuarios_papeis", () => {
  const NOME = "20261228150000_usuarios_papeis"

  it("num banco com usuário, ele vira ADMIN e os próximos nascem OPERADOR", async () => {
    // Banco à parte e de nome único. Não é removido no fim: some junto com o
    // Postgres embutido (ou com o contêiner do CI).
    const banco = `unistore_test_migracao_${Date.now()}`
    const url = new URL(exigirBancoDeTeste(process.env.DATABASE_URL))
    url.pathname = `/${banco}`
    await db.$executeRawUnsafe(`CREATE DATABASE "${banco}"`)

    const origem = path.join(RAIZ, "prisma")
    const pasta = mkdtempSync(path.join(tmpdir(), "unistore-migracao-"))
    const schema = path.join(pasta, "schema.prisma")
    const copiar = (nome: string) =>
      cpSync(path.join(origem, nome), path.join(pasta, nome), { recursive: true })
    const outro = new PrismaClient({ datasourceUrl: url.href })
    try {
      copiar("schema.prisma")
      copiar("migrations/migration_lock.toml")
      readdirSync(path.join(origem, "migrations"))
        .filter((m) => /^\d/.test(m) && m < NOME)
        .forEach((m) => copiar(`migrations/${m}`))
      aplicarMigrations(url.href, schema)
      await outro.$executeRaw`
        INSERT INTO "Usuario" ("id", "nome", "email", "senhaHash")
        VALUES ('teste', 'TESTE Antigo', 'teste-antigo', 'TESTE')
      `

      copiar(`migrations/${NOME}`)
      aplicarMigrations(url.href, schema)

      expect(
        await outro.usuario.findUniqueOrThrow({ where: { id: "teste" } })
      ).toMatchObject({
        papel: "ADMIN",
        ativo: true,
        versaoSessao: 0,
        deveTrocarSenha: false,
        ultimoAcesso: null,
      })
      expect(
        await outro.usuario.create({
          data: { nome: "TESTE Novo", email: "teste-novo", senhaHash: "TESTE" },
        })
      ).toMatchObject({ papel: "OPERADOR" })
    } finally {
      await outro.$disconnect()
      rmSync(pasta, { recursive: true, force: true })
    }
  }, 60_000)
})
