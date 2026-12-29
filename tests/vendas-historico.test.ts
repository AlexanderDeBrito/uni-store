import type { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it } from "vitest"
import { gerarChaveIdempotencia } from "@/lib/chave-idempotencia"
import { formatarCpf, mascararCpf } from "@/lib/cpf"
import { db } from "@/lib/db"
import { VENDAS_POR_PAGINA, consultarVendas } from "@/lib/vendas-consulta"
import { criarVenda } from "@/server/vendas"
import {
  criarCongregacao,
  criarEvento,
  criarProduto,
  criarUsuario,
  gerarCpf,
} from "./helpers/fabricas"
import { comoUsuario } from "./helpers/sessao"

/** Vendas gravadas direto, para encher páginas sem passar pelo estoque. */
async function gravar(quantas: number, dados: Partial<Prisma.VendaCreateManyInput> = {}) {
  await db.venda.createMany({
    data: Array.from({ length: quantas }, (_, i) => ({
      clienteNome: `TESTE Cliente ${i}`,
      formaPagamento: "PIX" as const,
      total: 1000,
      data: new Date(Date.UTC(2030, 0, 1, 12, 0, i)),
      ...dados,
    })),
  })
}

describe("páginas e totais", () => {
  it("o total é o do filtro inteiro, e as páginas não repetem nem pulam", async () => {
    const total = VENDAS_POR_PAGINA * 4 + 10 // acima do corte antigo, de 200
    await gravar(total, { data: new Date("2030-01-01T12:00:00Z") })

    const vistas = new Set<string>()
    for (let pagina = 1; pagina <= 5; pagina++) {
      const r = await consultarVendas("ADMIN", { pagina: String(pagina) })
      expect(r).toMatchObject({
        quantidade: total,
        total: total * 1000,
        paginas: 5,
        pagina,
      })
      expect(r.linhas).toHaveLength(pagina < 5 ? VENDAS_POR_PAGINA : 10)
      for (const l of r.linhas) vistas.add(l.id)
    }
    expect(vistas.size).toBe(total)
  })

  it("página inválida cai na mais próxima; sem venda, uma página vazia", async () => {
    expect(await consultarVendas("ADMIN", { pagina: "9" })).toMatchObject({
      linhas: [],
      quantidade: 0,
      total: 0,
      pagina: 1,
      paginas: 1,
    })
    await gravar(VENDAS_POR_PAGINA + 1)
    for (const [pedida, obtida] of [["99", 2], ["-3", 1], ["x", 1]] as const) {
      const r = await consultarVendas("ADMIN", { pagina: pedida })
      expect(r.pagina, pedida).toBe(obtida)
    }
  })
})

describe("filtros", () => {
  it("evento e setor, com mais de uma página e combinados", async () => {
    const evento = await criarEvento()
    const congregacao = await criarCongregacao()
    const vizinha = await criarCongregacao(congregacao.setorId)
    const deOutroSetor = await criarCongregacao()

    await gravar(VENDAS_POR_PAGINA + 5, {
      eventoId: evento.id,
      congregacaoId: congregacao.id,
    })
    await gravar(3, { congregacaoId: vizinha.id, total: 700 })
    await gravar(2, { eventoId: evento.id, congregacaoId: deOutroSetor.id })
    await gravar(4) // sem evento e sem congregação

    const totais = async (filtros: Parameters<typeof consultarVendas>[1]) => {
      const { quantidade, total } = await consultarVendas("OPERADOR", filtros)
      return [quantidade, total]
    }
    const n = VENDAS_POR_PAGINA + 5
    const setor = congregacao.setorId
    expect(await totais({ evento: evento.id })).toEqual([n + 2, (n + 2) * 1000])
    expect(await totais({ setor })).toEqual([n + 3, n * 1000 + 2100])
    expect(await totais({ setor, evento: evento.id })).toEqual([n, n * 1000])
    expect(await totais({ setor, forma: "DINHEIRO" })).toEqual([0, 0])
    expect(await totais({ evento: "nao-existe" })).toEqual([0, 0])
    expect(await totais({})).toEqual([n + 9, (n + 6) * 1000 + 2100])
  })

  it("o dia do filtro é o de Brasília; data inválida é ignorada", async () => {
    // 10/01 às 22h em Brasília já é dia 11 em UTC.
    await gravar(1, { data: new Date("2030-01-11T01:00:00Z") })
    const quantas = async (de: string, ate: string) =>
      (await consultarVendas("ADMIN", { de, ate })).quantidade
    expect(await quantas("2030-01-10", "2030-01-10")).toBe(1)
    expect(await quantas("2030-01-11", "2030-01-11")).toBe(0)
    expect(await quantas("lixo", "")).toBe(1)
  })
})

describe("o que cada papel recebe", () => {
  let cpf: string
  let responsavel: Awaited<ReturnType<typeof criarUsuario>>

  beforeEach(async () => {
    responsavel = await criarUsuario({ papel: "OPERADOR" })
    const produto = await criarProduto({
      usuarioId: responsavel.id,
      custoReferencia: 1234,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    cpf = gerarCpf()
    comoUsuario(responsavel)
    const res = await criarVenda({
      nome: "TESTE Cliente",
      cpf,
      formaPagamento: "PIX",
      itens: [{ variacaoId: produto.variacoes[0].id, quantidade: 1 }],
    })
    expect(res.ok).toBe(true)
  })

  it("OPERADOR: sem lucro, custo ou responsável, e com CPF mascarado", async () => {
    const r = await consultarVendas("OPERADOR", {})
    const [linha] = r.linhas
    expect(linha.cpf).toBe(mascararCpf(cpf))
    expect(linha).not.toHaveProperty("lucroTotal")
    expect(linha).not.toHaveProperty("responsavel")

    const enviado = JSON.stringify(r)
    expect(enviado).not.toContain(responsavel.nome)
    expect(enviado).not.toContain(formatarCpf(cpf))
    expect(enviado).not.toContain(cpf)
    expect(enviado).not.toMatch(/custo/i)
    expect(enviado).not.toContain("3766") // o lucro: 5000 - 1234
  })

  it("ADMIN: tudo", async () => {
    const [linha] = (await consultarVendas("ADMIN", {})).linhas
    expect(linha).toMatchObject({
      cpf: formatarCpf(cpf),
      lucroTotal: 3766,
      responsavel: responsavel.nome,
    })
  })

  it("busca por parte do CPF só acha para o ADMIN", async () => {
    const quantas = async (papel: "ADMIN" | "OPERADOR", q: string) =>
      (await consultarVendas(papel, { q })).quantidade
    const parte = cpf.slice(3)
    expect(await quantas("ADMIN", parte)).toBe(1)
    expect(await quantas("OPERADOR", parte)).toBe(0)
    expect(await quantas("OPERADOR", cpf)).toBe(1)
  })
})

it("a chave gerada pela tela é um UUID v4 aceito pelo servidor", () => {
  const chaves = Array.from({ length: 50 }, gerarChaveIdempotencia)
  for (const c of chaves) {
    expect(c).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  }
  expect(new Set(chaves).size).toBe(50)
})
