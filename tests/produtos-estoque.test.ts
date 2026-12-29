import { beforeEach, describe, expect, it } from "vitest"
import { SEM_PERMISSAO } from "@/lib/auth"
import { chaveDaCor } from "@/lib/cores"
import { db } from "@/lib/db"
import {
  MOVIMENTACOES_POR_PAGINA,
  consultarEstoque,
  consultarMovimentacoes,
} from "@/lib/estoque-consulta"
import { CATEGORIAS_DE_CADASTRO } from "@/lib/produto"
import { registrarAjuste, registrarEntrada } from "@/server/estoque"
import { adicionarVariacao, criarProduto as cadastrar } from "@/server/produtos"
import { criarReserva } from "@/server/reservas"
import { criarSolicitacao } from "@/server/solicitacoes"
import {
  criarCongregacao,
  criarEvento,
  criarModelo,
  criarProduto,
  criarUsuario,
} from "./helpers/fabricas"
import { comoUsuario, semSessao } from "./helpers/sessao"

const inicial = { ok: false }
let admin: Awaited<ReturnType<typeof criarUsuario>>

beforeEach(async () => {
  admin = await criarUsuario({ papel: "ADMIN" })
  comoUsuario(admin)
})

function formulario(campos: Record<string, string>) {
  const dados = new FormData()
  for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
  return dados
}

type Linha = { cor: string; tamanho: string; quantidade: number }

const enviarProduto = (variacoes: Linha[], campos: Record<string, string> = {}) =>
  cadastrar(
    inicial,
    formulario({
      nome: "TESTE Camiseta",
      categoria: "VESTUARIO",
      precoVenda: "50,00",
      custoReferencia: "20,00",
      variacoes: JSON.stringify(variacoes),
      ...campos,
    })
  )

const cores = async () =>
  (await db.variacao.findMany({ orderBy: { id: "asc" } })).map((v) => `${v.cor} ${v.tamanho}`)

describe("cadastro de produto", () => {
  it("estoque inicial vira entrada com origem própria", async () => {
    const { id: modeloId } = await criarModelo()
    expect(
      await enviarProduto(
        [
          { cor: "Preta", tamanho: "M", quantidade: 7 },
          { cor: "Preta", tamanho: "G", quantidade: 0 },
        ],
        { modeloId }
      )
    ).toMatchObject({ ok: true })
    const produto = await db.produto.findFirstOrThrow()
    expect(
      await adicionarVariacao(
        inicial,
        formulario({ produtoId: produto.id, cor: "Branca", tamanho: "M", quantidade: "3" })
      )
    ).toMatchObject({ ok: true })

    expect(
      await db.movimentacaoEstoque.findMany({ orderBy: { criadoEm: "asc" } })
    ).toMatchObject([
      { tipo: "ENTRADA", origem: "ESTOQUE_INICIAL", quantidade: 7, custoUnitario: 2000, usuarioId: admin.id },
      { tipo: "ENTRADA", origem: "ESTOQUE_INICIAL", quantidade: 3, custoUnitario: 2000, usuarioId: admin.id },
    ])
    const { linhas } = await consultarMovimentacoes("ADMIN", { origem: "ESTOQUE_INICIAL" })
    expect(linhas.map((l) => l.origem)).toEqual(["Estoque inicial", "Estoque inicial"])
  })

  it("vestuário sem tamanho escolhido é recusado", async () => {
    const { id: modeloId } = await criarModelo()
    expect(
      await enviarProduto([{ cor: "Preta", tamanho: "", quantidade: 1 }], { modeloId })
    ).toMatchObject({ ok: false, message: expect.stringContaining("tamanho") })
    expect(await db.produto.count()).toBe(0)
  })

  it("modelo novo nasce com o produto, e não sobra quando o produto falha", async () => {
    const linha = { cor: "Preta", tamanho: "M", quantidade: 1 }
    // Falha dentro da transação, depois de o modelo já ter sido criado.
    expect(
      await enviarProduto([{ ...linha, quantidade: 1 }], {
        modeloNovo: "TESTE Modelo novo",
        precoVenda: "99999999999,00",
      })
    ).toMatchObject({ ok: false })
    expect(await db.modelo.count()).toBe(0)
    expect(await db.produto.count()).toBe(0)

    expect(await enviarProduto([linha], { modeloNovo: " " })).toMatchObject({ ok: false })
    expect(await enviarProduto([linha])).toMatchObject({ ok: false })
    expect(
      await enviarProduto([linha], { modeloNovo: "TESTE Modelo novo" })
    ).toMatchObject({ ok: true })
    expect(await db.produto.findMany({ include: { modelo: true } })).toMatchObject([
      { modelo: { nome: "TESTE Modelo novo" } },
    ])
    expect(
      await enviarProduto([linha], { modeloNovo: "TESTE Modelo novo" })
    ).toMatchObject({ ok: false, message: expect.stringContaining("Já existe um modelo") })
    expect(await db.produto.count()).toBe(1)
  })

  it("alimento e institucional saem do cadastro novo, mas o banco segue aceitando", async () => {
    expect(CATEGORIAS_DE_CADASTRO.map((c) => c.value)).toEqual(["VESTUARIO", "ACESSORIO"])
    // Categoria que não usa modelo não exige modelo.
    expect(
      await enviarProduto([{ cor: "", tamanho: "", quantidade: 0 }], {
        categoria: "INSTITUCIONAL",
      })
    ).toMatchObject({ ok: true })
  })
})

describe("cor padronizada", () => {
  it("ignora acento, caixa e espaço só para comparar", () => {
    const chaves = ["Bordô", "bordo", "BORDÔ", "  Bordo\t"].map(chaveDaCor)
    expect(new Set(chaves)).toEqual(new Set(["bordo"]))
    expect(chaveDaCor("Azul  Marinho")).toBe("azul marinho")
    expect(chaveDaCor("Azul")).not.toBe(chaveDaCor("Azul Marinho"))
  })

  it("a primeira grafia vale para o sistema inteiro", async () => {
    const { id: modeloId } = await criarModelo()
    await enviarProduto([{ cor: " Bordô ", tamanho: "M", quantidade: 1 }], { modeloId })
    await enviarProduto([{ cor: "BORDO", tamanho: "G", quantidade: 1 }], { modeloId })
    expect(await cores()).toEqual(["Bordô M", "Bordô G"])
    expect(await db.cor.findMany()).toEqual([{ chave: "bordo", nome: "Bordô" }])
  })

  it("no mesmo produto, outra grafia é a mesma variação", async () => {
    const { id: modeloId } = await criarModelo()
    expect(
      await enviarProduto(
        [
          { cor: "Bordô", tamanho: "M", quantidade: 1 },
          { cor: "bordo", tamanho: "M", quantidade: 1 },
        ],
        { modeloId }
      )
    ).toMatchObject({ ok: false, message: expect.stringContaining("repetidas") })

    const produto = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Bordô", tamanho: "M", quantidade: 1 }],
    })
    const somar = (cor: string, tamanho: string) =>
      adicionarVariacao(
        inicial,
        formulario({ produtoId: produto.id, cor, tamanho, quantidade: "2" })
      )
    expect(await somar("BORDO", "M")).toMatchObject({ ok: false })
    // Ao mesmo tempo, em duas grafias: uma variação só.
    const juntos = await Promise.all([somar("bordo", "G"), somar("BORDÔ", "G")])
    expect(juntos.filter((r) => r.ok)).toHaveLength(1)
    expect(await cores()).toEqual(["Bordô M", "Bordô G"])
  })

  it("não mexe em duplicidade antiga e adota a grafia mais usada", async () => {
    for (const cor of ["bordo", "Bordô", "Bordô"]) {
      await criarProduto({
        usuarioId: admin.id,
        variacoes: [{ cor, tamanho: "M", quantidade: 1 }],
      })
    }
    const { id: modeloId } = await criarModelo()
    await enviarProduto([{ cor: "BORDO", tamanho: "M", quantidade: 1 }], { modeloId })
    expect(await cores()).toEqual(["bordo M", "Bordô M", "Bordô M", "Bordô M"])
  })
})

describe("ajuste manual", () => {
  let variacaoId: string
  const ajustar = (campos: Record<string, string>) =>
    registrarAjuste(
      inicial,
      formulario({ variacaoId, tipo: "AJUSTE_SAIDA", observacao: "TESTE", ...campos })
    )
  const saldo = async () =>
    (await db.variacao.findUniqueOrThrow({ where: { id: variacaoId } })).estoqueAtual

  beforeEach(async () => {
    const produto = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 10 }],
    })
    variacaoId = produto.variacoes[0].id
    await db.variacao.update({ where: { id: variacaoId }, data: { estoqueReservado: 4 } })
  })

  it("a saída para no reservado, mesmo com dois ajustes juntos", async () => {
    expect(await ajustar({ quantidade: "7" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("retirar 6"),
    })
    const juntos = await Promise.all([
      ajustar({ quantidade: "4" }),
      ajustar({ quantidade: "4" }),
    ])
    expect(juntos.filter((r) => r.ok)).toHaveLength(1)
    expect(await ajustar({ quantidade: "2" })).toMatchObject({ ok: true })
    expect(await saldo()).toBe(4)
    expect(await ajustar({ quantidade: "1" })).toMatchObject({ ok: false })
  })

  it("a saída para no zero", async () => {
    await db.variacao.update({ where: { id: variacaoId }, data: { estoqueReservado: 0 } })
    expect(await ajustar({ quantidade: "11" })).toMatchObject({ ok: false })
    expect(await ajustar({ quantidade: "10" })).toMatchObject({ ok: true })
    expect(await saldo()).toBe(0)
  })

  it.each([
    ["sem motivo", { observacao: "" }],
    ["com motivo em branco", { observacao: "   " }],
    ["de zero", { quantidade: "0" }],
    ["negativo", { quantidade: "-2" }],
    ["fracionário", { quantidade: "1.5" }],
    ["de produto inexistente", { variacaoId: "nao-existe", tipo: "AJUSTE_ENTRADA" }],
  ])("recusa ajuste %s", async (_, campos) => {
    expect(await ajustar({ quantidade: "1", ...campos })).toMatchObject({ ok: false })
    expect(await saldo()).toBe(10)
    expect(await db.movimentacaoEstoque.count()).toBe(1)
  })

  it("operador e anônimo não mexem no estoque nem cadastram", async () => {
    const tentativas = [
      () => ajustar({ quantidade: "1" }),
      () => registrarEntrada(inicial, formulario({ variacaoId, quantidade: "1", custoUnitario: "1" })),
      () => enviarProduto([{ cor: "Preta", tamanho: "M", quantidade: 1 }], { modeloNovo: "TESTE" }),
    ]
    comoUsuario(await criarUsuario({ papel: "OPERADOR" }))
    for (const tentar of tentativas) {
      expect(await tentar()).toEqual({ ok: false, message: SEM_PERMISSAO })
    }
    semSessao()
    for (const tentar of tentativas) {
      await expect(tentar()).rejects.toMatchObject({ url: "/login" })
    }
    expect(await saldo()).toBe(10)
  })
})

describe("de onde vem o reservado", () => {
  it("lista reserva e solicitação pelo código, e a conta fecha", async () => {
    const { variacoes } = await criarProduto({
      usuarioId: admin.id,
      custoReferencia: 1234,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 10 }],
    })
    const variacaoId = variacoes[0].id
    const evento = await criarEvento([variacaoId])
    const congregacao = await criarCongregacao()
    semSessao()
    expect(
      await criarReserva({
        eventoId: evento.id,
        nome: "TESTE Pessoa",
        telefone: "00000000000",
        itens: [{ variacaoId, quantidade: 2 }],
      })
    ).toMatchObject({ ok: true })
    expect(
      await criarSolicitacao({
        eventoId: evento.id,
        congregacaoId: congregacao.id,
        liderNome: "TESTE Líder",
        liderTelefone: "00000000000",
        itens: [
          { pessoaNome: "TESTE Um", variacaoId, quantidade: 1 },
          { pessoaNome: "TESTE Dois", variacaoId, quantidade: 2 },
        ],
      })
    ).toMatchObject({ ok: true })

    const linhas = await consultarEstoque({})
    expect(linhas).toMatchObject([
      {
        saldo: 10,
        reservado: 5,
        disponivel: 5,
        entradas: 10,
        saidas: 0,
        presas: [
          { codigo: "R-0001", tipo: "Reserva", evento: evento.nome, quantidade: 2 },
          { codigo: "S-0001", tipo: "Solicitação", evento: evento.nome, quantidade: 3 },
        ],
      },
    ])
    expect(linhas[0].presas[0].validade).toContain("fim do evento")
    // Nem custo nem nome de quem reservou saem daqui.
    expect(JSON.stringify(linhas)).not.toMatch(/1234|TESTE Pessoa|TESTE Líder|TESTE Um/)
  })
})

describe("histórico de movimentações", () => {
  it("passa das 200 sem cortar, repetir nem pular", async () => {
    const { variacoes } = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 0 }],
    })
    const total = MOVIMENTACOES_POR_PAGINA * 4 + 10
    await db.movimentacaoEstoque.createMany({
      data: Array.from({ length: total }, () => ({
        variacaoId: variacoes[0].id,
        tipo: "ENTRADA" as const,
        origem: "PRODUCAO" as const,
        quantidade: 1,
        data: new Date("2030-01-01T12:00:00Z"),
      })),
    })
    const vistas = new Set<string>()
    for (let pagina = 1; pagina <= 5; pagina++) {
      const r = await consultarMovimentacoes("ADMIN", { pagina: String(pagina) })
      expect(r).toMatchObject({ quantidade: total, paginas: 5, pagina })
      for (const l of r.linhas) vistas.add(l.id)
    }
    expect(vistas.size).toBe(total)
    expect((await consultarMovimentacoes("ADMIN", { pagina: "99" })).pagina).toBe(5)
  })

  it("filtra por período de Brasília, tipo, origem, produto e variação", async () => {
    const a = await criarProduto({
      usuarioId: admin.id,
      variacoes: [
        { cor: "Preta", tamanho: "M", quantidade: 0 },
        { cor: "Preta", tamanho: "G", quantidade: 0 },
      ],
    })
    const b = await criarProduto({
      usuarioId: admin.id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 0 }],
    })
    const gravar = (
      variacaoId: string,
      tipo: "ENTRADA" | "SAIDA" | "AJUSTE_SAIDA",
      origem: "PRODUCAO" | "VENDA" | "AJUSTE_MANUAL",
      data: string,
      quantidade: number
    ) =>
      db.movimentacaoEstoque.create({
        data: { variacaoId, tipo, origem, quantidade, data: new Date(data) },
      })
    // 23h30 do dia 10 em Brasília já é dia 11 em UTC.
    await gravar(a.variacoes[0].id, "ENTRADA", "PRODUCAO", "2030-01-11T02:30:00Z", 1)
    await gravar(a.variacoes[1].id, "SAIDA", "VENDA", "2030-01-11T12:00:00Z", 2)
    await gravar(b.variacoes[0].id, "AJUSTE_SAIDA", "AJUSTE_MANUAL", "2030-01-12T12:00:00Z", 3)

    const achar = async (filtros: Parameters<typeof consultarMovimentacoes>[1]) =>
      (await consultarMovimentacoes("ADMIN", filtros)).linhas.map((l) => l.quantidade)

    expect(await achar({})).toEqual([3, 2, 1])
    expect(await achar({ de: "2030-01-10", ate: "2030-01-10" })).toEqual([1])
    expect(await achar({ de: "2030-01-11" })).toEqual([3, 2])
    expect(await achar({ tipo: "SAIDA" })).toEqual([2])
    expect(await achar({ origem: "AJUSTE_MANUAL" })).toEqual([3])
    expect(await achar({ produto: a.id })).toEqual([2, 1])
    expect(await achar({ produto: a.variacoes[0].id })).toEqual([1])
    expect(await achar({ produto: a.id, origem: "AJUSTE_MANUAL" })).toEqual([])
    // Valor inventado na URL não derruba a página.
    expect(await achar({ tipo: "toString", origem: "X", de: "ontem" })).toEqual([3, 2, 1])
  })

  it("operador vê o histórico sem custo, responsável nem pedido", async () => {
    await criarProduto({
      usuarioId: admin.id,
      custoReferencia: 1234,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 5 }],
    })
    expect((await consultarMovimentacoes("ADMIN", {})).linhas).toMatchObject([
      { custoUnitario: 1234, responsavel: admin.nome, quantidade: 5 },
    ])
    const { linhas } = await consultarMovimentacoes("OPERADOR", {})
    expect(linhas).toMatchObject([{ quantidade: 5 }])
    for (const campo of ["custoUnitario", "responsavel", "pedido"]) {
      expect(linhas[0]).not.toHaveProperty(campo)
    }
  })
})
