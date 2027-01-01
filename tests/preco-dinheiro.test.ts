import { beforeEach, describe, expect, it } from "vitest"
import { TAMANHOS } from "@/lib/constantes"
import { db } from "@/lib/db"
import { descreverPrecos, restanteNaForma } from "@/lib/preco"
import { atualizarProduto, criarProduto as cadastrar } from "@/server/produtos"
import { criarVenda, editarVenda, type VendaPayload } from "@/server/vendas"
import { criarModelo, criarProduto, criarUsuario } from "./helpers/fabricas"
import { comoUsuario } from "./helpers/sessao"

const inicial = { ok: false }
type Forma = VendaPayload["formaPagamento"]

function formulario(campos: Record<string, string>) {
  const dados = new FormData()
  for (const [nome, valor] of Object.entries(campos)) dados.set(nome, valor)
  return dados
}

beforeEach(async () => {
  comoUsuario(await criarUsuario({ papel: "ADMIN" }))
})

describe("cadastro", () => {
  const cadastro = async (precoDinheiro: string) =>
    cadastrar(
      inicial,
      formulario({
        nome: "TESTE Camiseta",
        categoria: "VESTUARIO",
        modeloId: (await criarModelo()).id,
        precoVenda: "95.00",
        precoDinheiro,
        variacoes: JSON.stringify(
          ["XG", "G1", "G5"].map((tamanho) => ({ cor: "Verde", tamanho, quantidade: 2 }))
        ),
      })
    )

  it("guarda os dois preços e aceita os tamanhos G1 a G5", async () => {
    expect(TAMANHOS).toEqual(expect.arrayContaining(["G1", "G2", "G3", "G4", "G5"]))
    expect(await cadastro("90,00")).toMatchObject({ ok: true })
    const produto = await db.produto.findFirstOrThrow({ include: { variacoes: true } })
    expect(produto).toMatchObject({ precoVenda: 9500, precoDinheiro: 9000 })
    expect(produto.variacoes.map((v) => v.tamanho).sort()).toEqual(["G1", "G5", "XG"])

    // Apagar o campo na edição volta a valer o preço único.
    const editar = (precoDinheiro: string) =>
      atualizarProduto(
        inicial,
        formulario({ id: produto.id, nome: produto.nome, precoVenda: "95", precoDinheiro, ativo: "on" })
      )
    expect(await editar("88")).toMatchObject({ ok: true })
    expect(await db.produto.findFirstOrThrow()).toMatchObject({ precoDinheiro: 8800 })
    expect(await editar("")).toMatchObject({ ok: true })
    expect(await db.produto.findFirstOrThrow()).toMatchObject({ precoDinheiro: null })
  })

  it("vazio fica sem preço próprio; ilegível ou zero é recusado, não ignorado", async () => {
    for (const ruim of ["abc", "0", "-5"]) {
      expect(await cadastro(ruim)).toMatchObject({
        ok: false,
        message: expect.stringContaining("dinheiro"),
      })
    }
    expect(await db.produto.count()).toBe(0)
    expect(await cadastro("")).toMatchObject({ ok: true })
    expect(await db.produto.findFirstOrThrow()).toMatchObject({ precoDinheiro: null })
  })
})

describe("venda", () => {
  let variacaoId: string
  let produtoId: string

  beforeEach(async () => {
    const produto = await criarProduto({
      usuarioId: (await db.usuario.findFirstOrThrow()).id,
      precoVenda: 9500,
      custoReferencia: 5000,
      variacoes: [{ cor: "Verde", tamanho: "G1", quantidade: 10 }],
    })
    produtoId = produto.id
    variacaoId = produto.variacoes[0].id
    await precos({ precoDinheiro: 9000 })
  })

  const precos = (data: { precoVenda?: number; precoDinheiro?: number | null }) =>
    db.produto.update({ where: { id: produtoId }, data })
  const envio = (forma: Forma, pagamentos?: VendaPayload["pagamentos"], id?: string): VendaPayload => ({
    nome: "TESTE Cliente",
    formaPagamento: forma,
    pagamentos,
    itens: [{ id, variacaoId, quantidade: 2 }],
  })
  const unica = () => db.venda.findFirstOrThrow({ include: { itens: true, pagamentos: true } })

  it.each([
    ["DINHEIRO", 18000, 8000],
    ["PIX", 19000, 9000],
    ["CARTAO", 19000, 9000],
  ] as const)("toda em %s: total de %i", async (forma, total, lucroTotal) => {
    expect(await criarVenda(envio(forma))).toMatchObject({ ok: true })
    expect(await unica()).toMatchObject({
      total,
      lucroTotal,
      itens: [{ precoUnitario: total / 2 }],
      pagamentos: [{ forma, valor: total }],
    })
  })

  it("dividida com cartão ou Pix usa o preço de cartão e Pix", async () => {
    const dividir = (emCartao: number) =>
      criarVenda(
        envio("DINHEIRO", [
          { forma: "DINHEIRO", valor: 10000 },
          { forma: "CARTAO", valor: emCartao },
        ])
      )
    expect(await dividir(8000)).toMatchObject({ ok: false })
    expect(await dividir(9000)).toMatchObject({ ok: true })
    expect(await unica()).toMatchObject({ total: 19000 })
  })

  it("sem preço próprio, dinheiro custa o mesmo", async () => {
    await precos({ precoDinheiro: null })
    expect(await criarVenda(envio("DINHEIRO"))).toMatchObject({ ok: true })
    expect(await unica()).toMatchObject({ total: 19000 })
  })

  it("corrigir a forma de pagamento corrige o preço, ida e volta", async () => {
    await criarVenda(envio("PIX"))
    for (const [forma, total] of [["DINHEIRO", 18000], ["CARTAO", 19000]] as const) {
      const { id, itens } = await unica()
      expect(await editarVenda(id, envio(forma, undefined, itens[0].id))).toMatchObject({ ok: true })
      expect(await unica()).toMatchObject({
        total,
        formaPagamento: forma,
        itens: [{ id: itens[0].id, precoUnitario: total / 2 }],
      })
    }
  })

  it("se o preço mudou desde a venda, a correção mantém o da época", async () => {
    await criarVenda(envio("PIX"))
    await precos({ precoVenda: 12000, precoDinheiro: 11000 })
    const { id, itens } = await unica()
    expect(await editarVenda(id, envio("DINHEIRO", undefined, itens[0].id))).toMatchObject({ ok: true })
    expect(await unica()).toMatchObject({ total: 19000, itens: [{ precoUnitario: 9500 }] })
  })
})

describe("apoio às telas", () => {
  it("o restante já conta com o preço que a forma traz", () => {
    const total = (emDinheiro: boolean) => (emDinheiro ? 9000 : 9500)
    const cinquenta = [{ forma: "DINHEIRO", valor: 5000 }]
    expect(restanteNaForma("DINHEIRO", [], total)).toBe(9000)
    expect(restanteNaForma("DINHEIRO", cinquenta, total)).toBe(9000)
    expect(restanteNaForma("PIX", cinquenta, total)).toBe(4500)
  })

  it("só fala do dinheiro quando o preço é outro", () => {
    const texto = (precoDinheiro: number | null) =>
      descreverPrecos({ precoVenda: 9500, precoDinheiro }).replace(/\s/g, " ")
    expect(texto(9000)).toBe("R$ 95,00 (R$ 90,00 no dinheiro)")
    expect(texto(null)).toBe("R$ 95,00")
    expect(texto(9500)).toBe("R$ 95,00")
  })
})