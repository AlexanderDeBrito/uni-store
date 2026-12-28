import { revalidatePath } from "next/cache"
import { beforeEach, describe, expect, it } from "vitest"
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
  usuario = await criarUsuario()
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

describe("próximas fases", () => {
  it.todo("idempotência: envio duplo da mesma venda registra uma só")
  it.todo("autorização por papel: OPERADOR não executa ação de ADMIN")
  it.todo("revogação: usuário desativado perde o acesso com a sessão ainda aberta")
  it.todo("último administrador não pode ser removido nem rebaixado")
})
