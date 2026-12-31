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

  it("na recuperação a senha é provisória, a sessão cai e o bloqueio sai", async () => {
    const admin = await criarUsuario({ papel: "ADMIN", senha: "TESTE-antiga" })
    for (let i = 0; i < 6; i++) await fazerLogin(admin.email, "TESTE-errada")
    expect(await fazerLogin(admin.email, "TESTE-antiga")).toBe(false)

    await salvarAdministrador(db, { login: admin.email, senha: SENHA })
    expect(
      await db.usuario.findUniqueOrThrow({ where: { id: admin.id } })
    ).toMatchObject({
      papel: "ADMIN",
      deveTrocarSenha: true,
      versaoSessao: admin.versaoSessao + 1,
    })
    expect(await fazerLogin(admin.email, "TESTE-antiga")).toBe(false)
    expect(await fazerLogin(admin.email, SENHA)).toBe(true)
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
        await banco.usuario.findUniqueOrThrow({
          where: { id: "teste" },
          // Só colunas desta migration: as mais novas ainda não existem aqui.
          select: {
            papel: true,
            ativo: true,
            versaoSessao: true,
            deveTrocarSenha: true,
            ultimoAcesso: true,
          },
        })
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
          select: { papel: true },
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

it("migration pedido_lider: link que não estava encerrado segue aberto, protocolo continua e o reservado é só das reservas", async () => {
  await migrar(
    "20261229210000_pedido_lider",
    async (banco) => {
      await banco.$executeRaw`
        INSERT INTO "Evento" ("id", "nome", "slug", "status", "prazoReserva", "dataInicio", "atualizadoEm")
        VALUES ('ativo', 'TESTE Ativo', 'teste-ativo', 'ATIVO', '2030-01-01', now(), now()),
               ('encerrado', 'TESTE Encerrado', 'teste-encerrado', 'ENCERRADO', NULL, now(), now()),
               ('planejado', 'TESTE Planejado', 'teste-planejado', 'PLANEJADO', NULL, now(), now())
      `
      await banco.$executeRaw`INSERT INTO "Setor" ("id", "nome") VALUES ('s', 'TESTE Setor')`
      await banco.$executeRaw`
        INSERT INTO "Congregacao" ("id", "nome", "lider", "setorId") VALUES ('c', 'TESTE Cong', 'TESTE', 's')
      `
      await banco.$executeRaw`
        INSERT INTO "Produto" ("id", "nome", "categoria", "precoVenda", "atualizadoEm")
        VALUES ('p', 'TESTE Produto', 'VESTUARIO', 5000, now())
      `
      await banco.$executeRaw`
        INSERT INTO "Variacao" ("id", "produtoId", "cor", "tamanho", "estoqueAtual", "estoqueReservado")
        VALUES ('v1', 'p', 'Preta', 'M', 10, 5), ('v2', 'p', 'Preta', 'G', 10, 3)
      `
      await banco.$executeRaw`
        INSERT INTO "Reserva" ("id", "codigo", "eventoId", "congregacaoId", "nome", "telefone", "status")
        VALUES ('r1', 'R-0001', 'ativo', 'c', 'TESTE', '0', 'RESERVADA'),
               ('r2', 'R-0002', 'ativo', 'c', 'TESTE', '0', 'CANCELADA')
      `
      await banco.$executeRaw`
        INSERT INTO "ReservaItem" ("id", "reservaId", "variacaoId", "quantidade", "precoUnitario")
        VALUES ('i1', 'r1', 'v1', 2, 5000), ('i2', 'r2', 'v1', 7, 5000)
      `
      await banco.$executeRaw`
        INSERT INTO "Solicitacao" ("id", "codigo", "eventoId", "congregacaoId", "liderNome", "liderTelefone", "atualizadoEm")
        VALUES ('a', 'S-0041', 'ativo', 'c', 'TESTE', '0', now())
      `
    },
    async (banco) => {
      // Só as colunas que já existiam nesta altura das migrations.
      const eventos = await banco.evento.findMany({
        select: { id: true, pedidoPublicado: true, pedidoFechaEm: true },
        orderBy: { id: "asc" },
      })
      expect(eventos).toMatchObject([
        { id: "ativo", pedidoPublicado: true, pedidoFechaEm: new Date("2030-01-01T00:00:00Z") },
        { id: "encerrado", pedidoPublicado: false, pedidoFechaEm: null },
        { id: "planejado", pedidoPublicado: true, pedidoFechaEm: null },
      ])
      expect(
        await banco.variacao.findMany({ orderBy: { id: "asc" } })
      ).toMatchObject([
        { estoqueAtual: 10, estoqueReservado: 2 },
        { estoqueAtual: 10, estoqueReservado: 0 },
      ])
      expect(await banco.solicitacao.findMany()).toMatchObject([
        { codigo: "S-0041", status: "ABERTA", liderTelefone: "0", googleSub: null },
      ])
      expect(
        await banco.$queryRaw`SELECT nextval('"Solicitacao_codigo_seq"')::int AS n`
      ).toEqual([{ n: 42 }])
    }
  )
}, 60_000)

it("migration reserva_controles: evento não encerrado segue publicado, reserva antiga fica sem prazo próprio e o código continua", async () => {
  await migrar(
    "20261229230000_reserva_controles",
    async (banco) => {
      await banco.$executeRaw`
        INSERT INTO "Evento" ("id", "nome", "slug", "status", "prazoReserva", "dataInicio", "atualizadoEm")
        VALUES ('ativo', 'TESTE Ativo', 'teste-ativo', 'ATIVO', '2030-01-01', now(), now()),
               ('encerrado', 'TESTE Encerrado', 'teste-encerrado', 'ENCERRADO', NULL, now(), now()),
               ('planejado', 'TESTE Planejado', 'teste-planejado', 'PLANEJADO', NULL, now(), now())
      `
      // Um código foi pulado: a contagem das linhas repetiria o R-0007.
      await banco.$executeRaw`
        INSERT INTO "Reserva" ("id", "codigo", "eventoId", "nome", "telefone", "status")
        VALUES ('r1', 'R-0001', 'ativo', 'TESTE', '0', 'RESERVADA'),
               ('r2', 'R-0007', 'ativo', 'TESTE', '0', 'INADIMPLENTE')
      `
    },
    async (banco) => {
      const semLimites = { reservaMaxPecas: null, reservaExpiraHoras: null }
      expect(await banco.evento.findMany({ orderBy: { id: "asc" } })).toMatchObject([
        {
          id: "ativo",
          reservaPublicada: true,
          prazoReserva: new Date("2030-01-01T00:00:00Z"),
          ...semLimites,
        },
        { id: "encerrado", reservaPublicada: false, ...semLimites },
        { id: "planejado", reservaPublicada: true, ...semLimites },
      ])
      expect(await banco.reserva.findMany({ orderBy: { id: "asc" } })).toMatchObject([
        { codigo: "R-0001", status: "RESERVADA", expiraEm: null, encerradaEm: null },
        { codigo: "R-0007", status: "INADIMPLENTE", expiraEm: null, encerradaEm: null },
      ])
      expect(
        await banco.$queryRaw`SELECT nextval('"Reserva_codigo_seq"')::int AS n`
      ).toEqual([{ n: 8 }])
      expect(
        await banco.evento.create({
          data: { nome: "TESTE Novo", slug: "teste-novo", dataInicio: new Date() },
        })
      ).toMatchObject({ status: "PLANEJADO", reservaPublicada: false })
    }
  )
}, 60_000)
