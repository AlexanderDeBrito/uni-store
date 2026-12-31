import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { db } from "@/lib/db"
import {
  criarVenda,
  editarVenda,
  excluirVenda,
  type VendaPayload,
} from "@/server/vendas"
import {
  criarCongregacao,
  criarEvento,
  criarProduto,
  criarUsuario,
  gerarCpf,
} from "./helpers/fabricas"
import { comoUsuario, semSessao } from "./helpers/sessao"

let usuario: Awaited<ReturnType<typeof criarUsuario>>
let produto: Awaited<ReturnType<typeof criarProduto>>

beforeEach(async () => {
  usuario = await criarUsuario({ papel: "ADMIN" })
  produto = await criarProduto({
    usuarioId: usuario.id,
    precoVenda: 5000,
    custoReferencia: 2000,
    variacoes: [
      { cor: "Preta", tamanho: "M", quantidade: 5 },
      { cor: "Preta", tamanho: "G", quantidade: 5 },
      { cor: "Branca", tamanho: "M", quantidade: 5 },
    ],
  })
  comoUsuario(usuario)
})

/** Mesmo objeto que venda-form.tsx monta ao enviar. */
function payload(...itens: VendaPayload["itens"]): VendaPayload {
  return {
    nome: "TESTE Cliente",
    cpf: undefined,
    congregacaoId: undefined,
    liderNome: undefined,
    eventoId: undefined,
    formaPagamento: "PIX",
    observacoes: undefined,
    itens,
  }
}

/** Estoque das variações, na ordem Preta M, Preta G, Branca M. */
async function estoques() {
  const linhas = await db.variacao.findMany({
    where: { produtoId: produto.id },
  })
  return produto.variacoes.map(
    (v) => linhas.find((l) => l.id === v.id)?.estoqueAtual
  )
}

const saidas = () =>
  db.movimentacaoEstoque.findMany({ where: { tipo: "SAIDA" } })

describe("registrar venda", () => {
  it("baixa só a variação vendida e registra a saída", async () => {
    const [pretaM] = produto.variacoes

    const res = await criarVenda(
      payload({ variacaoId: pretaM.id, quantidade: 2 })
    )

    expect(res).toMatchObject({ ok: true, vendaId: expect.any(String) })
    expect(await estoques()).toEqual([3, 5, 5])

    const movimentacoes = await saidas()
    expect(movimentacoes).toHaveLength(1)
    expect(movimentacoes[0]).toMatchObject({
      variacaoId: pretaM.id,
      origem: "VENDA",
      quantidade: 2,
      vendaId: res.vendaId,
      usuarioId: usuario.id,
    })
    expect(revalidatePath).toHaveBeenCalledWith("/estoque")
  })

  it("grava itens, total, lucro e pagamento em centavos", async () => {
    const congregacao = await criarCongregacao()
    const evento = await criarEvento()
    const cpf = gerarCpf()

    const res = await criarVenda({
      ...payload({ variacaoId: produto.variacoes[0].id, quantidade: 2 }),
      cpf,
      congregacaoId: congregacao.id,
      liderNome: congregacao.lider,
      eventoId: evento.id,
    })

    const venda = await db.venda.findUniqueOrThrow({
      where: { id: res.vendaId },
      include: { itens: true, pagamentos: true, cliente: true },
    })
    expect(venda).toMatchObject({
      total: 10000,
      lucroTotal: 6000,
      usuarioId: usuario.id,
      congregacaoId: congregacao.id,
      eventoId: evento.id,
      cliente: { cpf },
      itens: [{ quantidade: 2, precoUnitario: 5000, custoUnitario: 2000 }],
      pagamentos: [{ forma: "PIX", valor: 10000 }],
    })
  })
})

describe("venda acima do disponível", () => {
  async function esperarNadaGravado() {
    expect(await estoques()).toEqual([5, 5, 5])
    expect(await saidas()).toHaveLength(0)
    expect(await db.venda.count()).toBe(0)
  }

  it("é recusada quando passa do estoque", async () => {
    const res = await criarVenda(
      payload({ variacaoId: produto.variacoes[0].id, quantidade: 6 })
    )

    expect(res.ok).toBe(false)
    expect(res.message).toContain("Estoque insuficiente")
    expect(res.message).toContain("Disponível: 5")
    await esperarNadaGravado()
  })

  it("não consome o saldo preso em reservas", async () => {
    const [pretaM] = produto.variacoes
    await db.variacao.update({
      where: { id: pretaM.id },
      data: { estoqueReservado: 3 },
    })

    const recusada = await criarVenda(
      payload({ variacaoId: pretaM.id, quantidade: 3 })
    )
    expect(recusada.ok).toBe(false)
    expect(recusada.message).toContain("Disponível: 2")
    await esperarNadaGravado()

    // O limite exato do disponível continua vendável, e a reserva fica intacta.
    const aceita = await criarVenda(
      payload({ variacaoId: pretaM.id, quantidade: 2 })
    )
    expect(aceita.ok).toBe(true)
    expect(
      await db.variacao.findUniqueOrThrow({ where: { id: pretaM.id } })
    ).toMatchObject({ estoqueAtual: 3, estoqueReservado: 3 })
  })

  it("desfaz a venda inteira se um dos itens não tiver saldo", async () => {
    const [pretaM, pretaG] = produto.variacoes

    const res = await criarVenda(
      payload(
        { variacaoId: pretaM.id, quantidade: 1 },
        { variacaoId: pretaG.id, quantidade: 6 }
      )
    )

    expect(res.ok).toBe(false)
    await esperarNadaGravado()
  })

  it("na disputa simultânea pelas últimas peças, só uma venda passa", async () => {
    const dados = payload({
      variacaoId: produto.variacoes[0].id,
      quantidade: 5,
    })

    const respostas = await Promise.all([criarVenda(dados), criarVenda(dados)])

    expect(respostas.map((r) => r.ok).sort()).toEqual([false, true])
    expect(respostas.find((r) => !r.ok)?.message).toContain("Disponível: 0")
    expect(await estoques()).toEqual([0, 5, 5])
    expect(await db.venda.count()).toBe(1)
    expect(await saidas()).toHaveLength(1)
  })
})

describe("sem sessão", () => {
  it("criar, editar e excluir venda redirecionam para /login sem gravar", async () => {
    const dados = payload({
      variacaoId: produto.variacoes[0].id,
      quantidade: 1,
    })
    const { vendaId } = await criarVenda(dados)
    if (!vendaId) throw new Error("a venda de preparação falhou")
    semSessao()

    const paraLogin = { name: "RedirectDeTeste", url: "/login" }
    await expect(criarVenda(dados)).rejects.toMatchObject(paraLogin)
    await expect(editarVenda(vendaId, dados)).rejects.toMatchObject(paraLogin)
    await expect(excluirVenda(vendaId)).rejects.toMatchObject(paraLogin)

    expect(await db.venda.count()).toBe(1)
    expect(await estoques()).toEqual([4, 5, 5])
    expect(await db.movimentacaoEstoque.count()).toBe(4) // 3 entradas + 1 saída
  })
})

describe("envio repetido", () => {
  const dados = () => ({
    ...payload({ variacaoId: produto.variacoes[0].id, quantidade: 2 }),
    chaveIdempotencia: randomUUID(),
  })

  async function esperarUmaVendaSo() {
    expect(await db.venda.count()).toBe(1)
    expect(await db.vendaPagamento.count()).toBe(1)
    expect(await saidas()).toHaveLength(1)
    expect(await estoques()).toEqual([3, 5, 5])
  }

  it("um depois do outro devolve a mesma venda, sem baixar de novo", async () => {
    const envio = dados()
    const primeiro = await criarVenda(envio)
    const segundo = await criarVenda(envio)

    expect(primeiro).toMatchObject({ ok: true })
    expect(primeiro.repetida).toBeUndefined()
    expect(segundo).toMatchObject({
      ok: true,
      repetida: true,
      vendaId: primeiro.vendaId,
    })
    await esperarUmaVendaSo()
  })

  it("ao mesmo tempo também, com CPF novo no meio", async () => {
    const envio = { ...dados(), cpf: gerarCpf() }
    const respostas = await Promise.all(
      Array.from({ length: 4 }, () => criarVenda(envio))
    )

    expect(respostas.every((r) => r.ok)).toBe(true)
    expect(new Set(respostas.map((r) => r.vendaId)).size).toBe(1)
    expect(respostas.filter((r) => !r.repetida)).toHaveLength(1)
    await esperarUmaVendaSo()
  })

  it("ao mesmo tempo levando a última peça, nenhum dos dois vira erro", async () => {
    const envio = {
      ...dados(),
      itens: [{ variacaoId: produto.variacoes[0].id, quantidade: 5 }],
    }
    const respostas = await Promise.all([criarVenda(envio), criarVenda(envio)])
    expect(respostas.map((r) => r.ok)).toEqual([true, true])
    expect(await db.venda.count()).toBe(1)
    expect(await estoques()).toEqual([0, 5, 5])
  })

  it("chaves diferentes são vendas diferentes; recusada não gasta a chave", async () => {
    await criarVenda(dados())
    await criarVenda(dados())
    expect(await db.venda.count()).toBe(2)

    const envio = dados()
    const recusada = await criarVenda({
      ...envio,
      itens: [{ variacaoId: produto.variacoes[0].id, quantidade: 9 }],
    })
    expect(recusada.ok).toBe(false)
    const corrigida = await criarVenda({
      ...envio,
      itens: [{ variacaoId: produto.variacoes[0].id, quantidade: 1 }],
    })
    expect(corrigida).toMatchObject({ ok: true })
    expect(corrigida.repetida).toBeUndefined()
    expect(await db.venda.count()).toBe(3)
  })
})

describe("total e pagamentos", () => {
  it("total é a soma de quantidade × preço; pagamento dividido é gravado", async () => {
    const outro = await criarProduto({
      usuarioId: usuario.id,
      precoVenda: 1999,
      variacoes: [{ cor: "", tamanho: "", quantidade: 10 }],
    })
    const { vendaId } = await criarVenda({
      ...payload(
        { variacaoId: produto.variacoes[0].id, quantidade: 2 },
        { variacaoId: outro.variacoes[0].id, quantidade: 3 }
      ),
      pagamentos: [
        { forma: "DINHEIRO", valor: 5997 },
        { forma: "CARTAO", valor: 10000 },
      ],
    })

    const venda = await lerVenda(vendaId)
    expect(venda.total).toBe(2 * 5000 + 3 * 1999)
    expect(venda.formaPagamento).toBe("CARTAO") // a maior parte
    expect(formas(venda)).toEqual(["CARTAO:10000", "DINHEIRO:5997"])
  })

  it.each([9999, 10001])("pagamentos somando %i para 10000 são recusados", async (valor) => {
    const res = await criarVenda({
      ...payload({ variacaoId: produto.variacoes[0].id, quantidade: 2 }),
      pagamentos: [{ forma: "PIX", valor }],
    })
    expect(res.ok).toBe(false)
    expect(res.message).toContain("não fecha com o total")
    expect(await db.venda.count()).toBe(0)
    expect(await estoques()).toEqual([5, 5, 5])
  })

  it("preço adulterado no envio é ignorado: vale o do banco", async () => {
    const adulterado = {
      variacaoId: produto.variacoes[0].id,
      quantidade: 1,
      precoUnitario: 1,
      preco: 1,
    }
    const res = await criarVenda({
      ...payload(adulterado),
      ...{ total: 1 },
    })
    const venda = await lerVenda(res.vendaId)
    expect(venda.total).toBe(5000)
    expect(venda.itens[0].precoUnitario).toBe(5000)

    const pagandoMenos = await criarVenda({
      ...payload(adulterado),
      pagamentos: [{ forma: "PIX", valor: 1 }],
    })
    expect(pagandoMenos.ok).toBe(false)
  })
})

describe("dados inválidos", () => {
  const recusar = async (dados: VendaPayload, mensagem: string) => {
    const res = await criarVenda(dados)
    expect(res).toMatchObject({ ok: false, message: expect.any(String) })
    expect(res.message).toContain(mensagem)
    expect(await db.venda.count()).toBe(0)
    expect(await db.cliente.count()).toBe(0)
    expect(await estoques()).toEqual([5, 5, 5])
  }
  const um = () => payload({ variacaoId: produto.variacoes[0].id, quantidade: 1 })

  it("nome é obrigatório", () => recusar({ ...um(), nome: "   " }, "nome"))

  it("CPF é opcional, mas preenchido tem de ser válido", async () => {
    await recusar({ ...um(), cpf: "11111111111" }, "CPF inválido")
    expect(await criarVenda({ ...um(), cpf: "" })).toMatchObject({ ok: true })
    expect(await db.cliente.count()).toBe(0)
  })

  it.each([0, -1, 1.5, Number.NaN])("quantidade %d", (quantidade) =>
    recusar(
      payload({ variacaoId: produto.variacoes[0].id, quantidade }),
      "uantidade"
    )
  )

  it("variação inexistente", () =>
    recusar(
      payload({ variacaoId: "nao-existe", quantidade: 1 }),
      "Produto não encontrado"
    ))

  it("produto inativo", async () => {
    await db.produto.update({
      where: { id: produto.id },
      data: { ativo: false },
    })
    await recusar(um(), "não está mais à venda")
  })

  it("erro inesperado não expõe detalhe do banco nem dados no log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    await recusar(
      { ...um(), congregacaoId: "nao-existe" },
      "Não foi possível concluir"
    )
    expect(JSON.stringify(log.mock.calls)).not.toContain("TESTE Cliente")
    log.mockRestore()
  })
})

describe("editar venda", () => {
  let vendaId: string
  let itemId: string

  /** Venda de 2 Preta M a 5000, paga em dinheiro + Pix; depois o preço sobe. */
  beforeEach(async () => {
    const res = await criarVenda({
      ...payload({ variacaoId: produto.variacoes[0].id, quantidade: 2 }),
      pagamentos: [
        { forma: "DINHEIRO", valor: 4000 },
        { forma: "PIX", valor: 6000 },
      ],
    })
    if (!res.vendaId) throw new Error("a venda de preparação falhou")
    vendaId = res.vendaId
    itemId = (await lerVenda(vendaId)).itens[0].id
    await db.produto.update({
      where: { id: produto.id },
      data: { precoVenda: 7000 },
    })
  })

  const gravado = (quantidade: number) => ({
    id: itemId,
    variacaoId: produto.variacoes[0].id,
    quantidade,
  })
  const deEdicao = () =>
    db.movimentacaoEstoque.findMany({ where: { origem: "EDICAO_VENDA" } })

  it("corrigir só o nome não mexe em preço, pagamentos nem estoque", async () => {
    const antes = await lerVenda(vendaId)
    const res = await editarVenda(vendaId, {
      ...payload(gravado(2)),
      nome: "TESTE Outro Nome",
    })

    expect(res).toMatchObject({ ok: true })
    const depois = await lerVenda(vendaId)
    expect(depois.clienteNome).toBe("TESTE Outro Nome")
    expect(depois.total).toBe(10000)
    expect(depois.lucroTotal).toBe(antes.lucroTotal)
    expect(depois.itens).toEqual(antes.itens)
    expect(depois.pagamentos).toEqual(antes.pagamentos)
    expect(await estoques()).toEqual([3, 5, 5])
    expect(await deEdicao()).toHaveLength(0)
  })

  it("mudar a quantidade mantém o preço da época; item novo entra pelo atual", async () => {
    const res = await editarVenda(vendaId, {
      ...payload(gravado(3), {
        variacaoId: produto.variacoes[2].id,
        quantidade: 1,
      }),
      pagamentos: [
        { forma: "DINHEIRO", valor: 4000 },
        { forma: "PIX", valor: 18000 },
      ],
    })

    expect(res).toMatchObject({ ok: true })
    const venda = await lerVenda(vendaId)
    expect(venda.total).toBe(3 * 5000 + 7000)
    expect(venda.lucroTotal).toBe(3 * 3000 + 5000)
    expect(
      venda.itens.map((i) => `${i.quantidade}x${i.precoUnitario}`).sort()
    ).toEqual(["1x7000", "3x5000"])
    expect(formas(venda)).toEqual(["DINHEIRO:4000", "PIX:18000"])

    // Só a diferença: +1 Preta M e +1 Branca M.
    expect(await estoques()).toEqual([2, 5, 4])
    expect(
      (await deEdicao()).map((m) => `${m.tipo}:${m.quantidade}`)
    ).toEqual(["SAIDA:1", "SAIDA:1"])
  })

  it("trocar a variação devolve uma, baixa a outra e usa o preço atual", async () => {
    const res = await editarVenda(vendaId, {
      ...payload({ ...gravado(1), variacaoId: produto.variacoes[1].id }),
      pagamentos: [{ forma: "PIX", valor: 7000 }],
    })
    expect(res).toMatchObject({ ok: true })
    expect(await estoques()).toEqual([5, 4, 5])
    expect((await lerVenda(vendaId)).itens).toMatchObject([
      { variacaoId: produto.variacoes[1].id, precoUnitario: 7000 },
    ])
  })

  it("venda dividida com total novo exige informar os pagamentos", async () => {
    const res = await editarVenda(vendaId, payload(gravado(1)))
    expect(res.ok).toBe(false)
    expect(res.message).toContain("não fecha com o total")
    expect(formas(await lerVenda(vendaId))).toEqual([
      "DINHEIRO:4000",
      "PIX:6000",
    ])
    expect(await estoques()).toEqual([3, 5, 5])
  })

  it("acima do disponível é recusada e nada muda", async () => {
    const res = await editarVenda(vendaId, payload(gravado(6)))
    expect(res.message).toContain("Estoque insuficiente")
    expect(await estoques()).toEqual([3, 5, 5])
    expect((await lerVenda(vendaId)).itens[0].quantidade).toBe(2)
  })

  it("item que não é desta venda é recusado", async () => {
    const res = await editarVenda(
      vendaId,
      payload({ ...gravado(2), id: "de-outra-venda" })
    )
    expect(res.message).toContain("mudou depois que você a abriu")
  })

  it("edições simultâneas: o estoque bate com a venda que ficou", async () => {
    const editar = (quantidade: number) =>
      editarVenda(vendaId, {
        ...payload(gravado(quantidade)),
        pagamentos: [{ forma: "PIX", valor: quantidade * 5000 }],
      })
    const respostas = await Promise.all([editar(1), editar(4), editar(5)])

    expect(respostas.map((r) => r.ok)).toEqual([true, true, true])
    const venda = await lerVenda(vendaId)
    expect(venda.itens).toHaveLength(1)
    expect(venda.pagamentos).toHaveLength(1)
    expect(venda.pagamentos[0].valor).toBe(venda.total)
    expect(await estoques()).toEqual([5 - venda.itens[0].quantidade, 5, 5])
    await esperarEstoqueIgualAoHistorico()
  })

  it("exclusão devolve o estoque uma vez só, mesmo em dobro", async () => {
    const respostas = await Promise.all([
      excluirVenda(vendaId),
      excluirVenda(vendaId),
    ])
    expect(respostas.map((r) => r.ok).sort()).toEqual([false, true])
    expect(await db.venda.count()).toBe(0)
    expect(await db.vendaPagamento.count()).toBe(0)
    expect(await estoques()).toEqual([5, 5, 5])
    await esperarEstoqueIgualAoHistorico()
  })
})

it("vendas simultâneas com as mesmas peças em ordem trocada não se travam", async () => {
  const [a, b] = produto.variacoes.map((v) => ({
    variacaoId: v.id,
    quantidade: 1,
  }))
  const respostas = await Promise.all([
    criarVenda(payload(a, b)),
    criarVenda(payload(b, a)),
    criarVenda(payload(a, b)),
    criarVenda(payload(b, a)),
  ])
  expect(respostas.map((r) => r.message)).toEqual(
    Array(4).fill("Venda registrada.")
  )
  expect(await estoques()).toEqual([1, 1, 5])
})

async function lerVenda(id: string | undefined) {
  if (!id) throw new Error("a venda não foi criada")
  return db.venda.findUniqueOrThrow({
    where: { id },
    include: { itens: true, pagamentos: { orderBy: { id: "asc" } } },
  })
}

const formas = (v: { pagamentos: { forma: string; valor: number }[] }) =>
  v.pagamentos.map((p) => `${p.forma}:${p.valor}`).sort()

/** O saldo em cache tem de ser a soma das movimentações. */
async function esperarEstoqueIgualAoHistorico() {
  for (const v of await db.variacao.findMany({
    include: { movimentacoes: true },
  })) {
    const saldo = v.movimentacoes.reduce(
      (acc, m) =>
        acc + (m.tipo.includes("ENTRADA") ? m.quantidade : -m.quantidade),
      0
    )
    expect(v.estoqueAtual).toBe(saldo)
  }
}
