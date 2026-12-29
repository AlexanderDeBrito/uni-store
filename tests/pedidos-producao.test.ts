import { randomUUID } from "node:crypto"
import type { StatusPedidoProducao } from "@prisma/client"
import { beforeEach, describe, expect, it } from "vitest"
import { SEM_PERMISSAO } from "@/lib/auth"
import { pedidoAtrasado } from "@/lib/constantes"
import { inicioDeHoje } from "@/lib/data"
import { db } from "@/lib/db"
import { consultarPedidos } from "@/lib/pedidos-consulta"
import {
  cancelarPedido,
  confirmarRecebimento,
  criarPedido,
  encerrarComFalta,
  iniciarProducao,
  type RecebimentoPayload,
} from "@/server/pedidos-producao"
import { criarModelo, criarProduto, criarUsuario } from "./helpers/fabricas"
import { comoUsuario, semSessao } from "./helpers/sessao"

let admin: Awaited<ReturnType<typeof criarUsuario>>
let modeloId: string

beforeEach(async () => {
  admin = await criarUsuario({ papel: "ADMIN" })
  modeloId = (await criarModelo()).id
  comoUsuario(admin)
})

type NovoItem = {
  cor?: string
  tamanho?: string
  quantidadePedida?: unknown
  precoUnitario?: string
}

function enviarPedido(itens: NovoItem[], campos: Record<string, string> = {}) {
  const dados = new FormData()
  const todos = {
    identificacao: "TESTE Lote",
    fornecedor: "TESTE Fábrica",
    dataPedido: "2030-01-01",
    dataPrevisaoEntrega: "2030-01-10",
    precoPorPeca: "20,00",
    precoVendaSugerido: "50,00",
    itens: JSON.stringify(
      itens.map((i) => ({
        modeloId,
        cor: "Preta",
        tamanho: "M",
        quantidadePedida: 10,
        ...i,
      }))
    ),
    ...campos,
  }
  for (const [nome, valor] of Object.entries(todos)) dados.set(nome, valor)
  return criarPedido({ ok: false }, dados)
}

/** Pedido com 10 Preta M e 5 Preta G, salvo se `itens` disser outra coisa. */
async function novoPedido(
  itens: NovoItem[] = [{}, { tamanho: "G", quantidadePedida: 5 }],
  campos: Record<string, string> = {}
) {
  expect(await enviarPedido(itens, campos)).toMatchObject({ ok: true })
  return db.pedidoProducao.findFirstOrThrow({
    orderBy: { criadoEm: "desc" },
    include: { itens: { orderBy: { id: "asc" } } },
  })
}

type Pedido = Awaited<ReturnType<typeof novoPedido>>
type Contado = { boa?: number; avariada?: number; motivoAvaria?: string }

/** Contagem na ordem dos itens do pedido. */
function contagem(
  pedido: Pedido,
  itens: Contado[],
  extra: Partial<RecebimentoPayload> = {}
): RecebimentoPayload {
  return {
    pedidoId: pedido.id,
    chaveIdempotencia: randomUUID(),
    recebimentosVistos: 0,
    itens: itens.map((c, i) => ({
      itemId: pedido.itens[i].id,
      boa: 0,
      avariada: 0,
      ...c,
    })),
    ...extra,
  }
}

const ler = (id: string) =>
  db.pedidoProducao.findUniqueOrThrow({
    where: { id },
    include: { itens: { orderBy: { id: "asc" } } },
  })

async function saldos() {
  const linhas = await db.variacao.findMany()
  return Object.fromEntries(linhas.map((v) => [`${v.cor} ${v.tamanho}`, v.estoqueAtual]))
}

/** A regra de ouro: a soma das movimentações é o saldo de cada variação. */
async function conferirLivro() {
  for (const v of await db.variacao.findMany({ include: { movimentacoes: true } })) {
    const soma = v.movimentacoes.reduce(
      (acc, m) => acc + (m.tipo.endsWith("ENTRADA") ? m.quantidade : -m.quantidade),
      0
    )
    expect(soma, `${v.cor} ${v.tamanho}`).toBe(v.estoqueAtual)
  }
}

describe("criar pedido", () => {
  it("guarda quem criou e o custo de cada item; sem custo próprio vale o do pedido", async () => {
    const pedido = await novoPedido([
      {},
      { tamanho: "G", quantidadePedida: 5, precoUnitario: "27,50" },
    ])
    expect(pedido).toMatchObject({
      status: "ENCOMENDADO",
      criadoPorId: admin.id,
      precoPorPeca: 2000,
      itens: [{ precoUnitario: 2000 }, { precoUnitario: 2750 }],
    })
    expect(await consultarPedidos("ADMIN")).toMatchObject([
      { criadoPor: admin.nome, pedidas: 15, valorTotal: 10 * 2000 + 5 * 2750 },
    ])
  })

  it.each([
    ["quantidade zero", { quantidadePedida: 0 }],
    ["quantidade negativa", { quantidadePedida: -1 }],
    ["quantidade fracionária", { quantidadePedida: 1.5 }],
    ["sem tamanho", { tamanho: "" }],
    ["sem cor", { cor: " " }],
    ["custo inválido", { precoUnitario: "abc" }],
    ["custo zero", { precoUnitario: "0" }],
  ])("recusa item com %s", async (_, item) => {
    expect(await enviarPedido([item])).toMatchObject({ ok: false })
    expect(await db.pedidoProducao.count()).toBe(0)
  })

  it("recusa a mesma peça em duas linhas, mesmo com a cor em outra grafia", async () => {
    expect(
      await enviarPedido([{ cor: "Bordô" }, { cor: "BORDO " }])
    ).toMatchObject({ ok: false, message: expect.stringContaining("repetidos") })
  })

  it("recusa previsão antes da data do pedido", async () => {
    expect(
      await enviarPedido([{}], { dataPrevisaoEntrega: "2029-12-31" })
    ).toMatchObject({ ok: false })
  })
})

describe("passagens de status", () => {
  const TODOS: StatusPedidoProducao[] = [
    "ENCOMENDADO",
    "EM_PRODUCAO",
    "RECEBIDO_PARCIAL",
    "RECEBIDO",
    "ENCERRADO",
    "CANCELADO",
  ]
  const acoes: [string, (p: Pedido) => Promise<{ ok: boolean }>, StatusPedidoProducao, StatusPedidoProducao[]][] = [
    ["iniciar", (p) => iniciarProducao(p.id), "EM_PRODUCAO", ["ENCOMENDADO"]],
    ["cancelar", (p) => cancelarPedido(p.id), "CANCELADO", ["ENCOMENDADO", "EM_PRODUCAO"]],
    ["encerrar", (p) => encerrarComFalta(p.id, "TESTE"), "ENCERRADO", ["RECEBIDO_PARCIAL"]],
    [
      "receber parte",
      (p) => confirmarRecebimento(contagem(p, [{ boa: 1 }])),
      "RECEBIDO_PARCIAL",
      ["ENCOMENDADO", "EM_PRODUCAO", "RECEBIDO_PARCIAL"],
    ],
  ]

  it.each(acoes)("%s só sai dos status permitidos", async (_, acao, destino, permitidos) => {
    for (const de of TODOS) {
      const pedido = await novoPedido()
      await db.pedidoProducao.update({ where: { id: pedido.id }, data: { status: de } })

      const passou = permitidos.includes(de)
      expect((await acao(pedido)).ok, de).toBe(passou)
      expect((await ler(pedido.id)).status, de).toBe(passou ? destino : de)
    }
  })

  it("cancelar sem recebimento registra quem e quando", async () => {
    const pedido = await novoPedido()
    expect(await cancelarPedido(pedido.id)).toMatchObject({ ok: true })
    expect(await ler(pedido.id)).toMatchObject({
      status: "CANCELADO",
      encerradoPorId: admin.id,
      encerradoEm: expect.any(Date),
    })
  })

  it("depois de receber, até só avaria, não cancela: encerra com falta e motivo", async () => {
    const pedido = await novoPedido()
    await confirmarRecebimento(
      contagem(pedido, [{ avariada: 2, motivoAvaria: "TESTE mancha" }])
    )
    expect(await cancelarPedido(pedido.id)).toMatchObject({
      ok: false,
      message: expect.stringContaining("Encerre"),
    })
    expect(await encerrarComFalta(pedido.id, "  ")).toMatchObject({ ok: false })
    expect(await encerrarComFalta(pedido.id, " TESTE não vem ")).toMatchObject({ ok: true })
    expect(await ler(pedido.id)).toMatchObject({
      status: "ENCERRADO",
      motivoEncerramento: "TESTE não vem",
      encerradoPorId: admin.id,
    })
  })

  it("atrasa só depois do dia previsto, e só enquanto falta peça", () => {
    const hoje = inicioDeHoje()
    const ontem = new Date(hoje.getTime() - 24 * 60 * 60 * 1000)
    const atrasado = (status: StatusPedidoProducao, dataPrevisaoEntrega: Date) =>
      pedidoAtrasado({ status, dataPrevisaoEntrega })
    expect(atrasado("EM_PRODUCAO", hoje)).toBe(false)
    expect(TODOS.filter((s) => atrasado(s, ontem))).toEqual([
      "ENCOMENDADO",
      "EM_PRODUCAO",
      "RECEBIDO_PARCIAL",
    ])
  })
})

describe("recebimento", () => {
  it("total: fecha o pedido e liga cada entrada ao pedido, à contagem e a quem recebeu", async () => {
    const pedido = await novoPedido([
      {},
      { tamanho: "G", quantidadePedida: 5, precoUnitario: "27,50" },
    ])
    const payload = contagem(pedido, [{ boa: 10 }, { boa: 5 }], { observacao: "TESTE obs" })
    expect(await confirmarRecebimento(payload)).toMatchObject({ ok: true })

    expect((await ler(pedido.id)).status).toBe("RECEBIDO")
    expect(await saldos()).toEqual({ "Preta M": 10, "Preta G": 5 })

    const recebimento = await db.recebimento.findFirstOrThrow()
    expect(recebimento).toMatchObject({
      pedidoId: pedido.id,
      usuarioId: admin.id,
      observacao: "TESTE obs",
    })
    const movimentacoes = await db.movimentacaoEstoque.findMany({
      orderBy: { quantidade: "desc" },
    })
    const ligacao = {
      tipo: "ENTRADA",
      origem: "PRODUCAO",
      pedidoId: pedido.id,
      recebimentoId: recebimento.id,
      usuarioId: admin.id,
    }
    expect(movimentacoes).toMatchObject([
      { ...ligacao, quantidade: 10, custoUnitario: 2000 },
      { ...ligacao, quantidade: 5, custoUnitario: 2750 },
    ])
    await conferirLivro()
  })

  it("parcial em duas etapas, com avaria: só a boa entra e a avariada continua faltando", async () => {
    const pedido = await novoPedido()
    await confirmarRecebimento(
      contagem(pedido, [
        { boa: 6, avariada: 1, motivoAvaria: "TESTE estampa" },
        { boa: 5 },
      ])
    )
    expect((await ler(pedido.id)).status).toBe("RECEBIDO_PARCIAL")
    expect(await saldos()).toEqual({ "Preta M": 6, "Preta G": 5 })
    expect(await consultarPedidos("ADMIN")).toMatchObject([
      {
        faltam: 4,
        avariadas: 1,
        semContagem: 0,
        recebimentos: [
          {
            responsavel: admin.nome,
            itens: [{ boa: 6, avariada: 1, motivoAvaria: "TESTE estampa" }, { boa: 5 }],
          },
        ],
      },
    ])

    await confirmarRecebimento(contagem(pedido, [{ boa: 4 }], { recebimentosVistos: 1 }))
    expect((await ler(pedido.id)).status).toBe("RECEBIDO")
    expect(await saldos()).toEqual({ "Preta M": 10, "Preta G": 5 })
    expect(await db.recebimento.count()).toBe(2)
    await conferirLivro()
  })

  it("sobra pede confirmação e, confirmada, entra e fica registrada", async () => {
    const pedido = await novoPedido([{}])
    const payload = contagem(pedido, [{ boa: 12 }])
    expect(await confirmarRecebimento(payload)).toMatchObject({
      ok: false,
      pedeConfirmacao: true,
    })
    expect(await db.recebimento.count()).toBe(0)
    expect(await db.movimentacaoEstoque.count()).toBe(0)

    expect(
      await confirmarRecebimento({ ...payload, confirmarSobra: true })
    ).toMatchObject({ ok: true })
    expect(await saldos()).toEqual({ "Preta M": 12 })
    expect(await db.recebimentoItem.findMany()).toMatchObject([
      { quantidadeBoa: 12, quantidadeSobra: 2 },
    ])
    expect((await ler(pedido.id)).status).toBe("RECEBIDO")
    await conferirLivro()
  })

  it("encerrado com falta mantém o que entrou e não recebe mais", async () => {
    const pedido = await novoPedido([{}])
    await confirmarRecebimento(contagem(pedido, [{ boa: 3 }]))
    await encerrarComFalta(pedido.id, "TESTE")
    expect(
      await confirmarRecebimento(contagem(pedido, [{ boa: 7 }], { recebimentosVistos: 1 }))
    ).toMatchObject({ ok: false })
    expect(await saldos()).toEqual({ "Preta M": 3 })
    await conferirLivro()
  })

  it("o mesmo envio repetido, em seguida ou ao mesmo tempo, entra uma vez", async () => {
    const pedido = await novoPedido([{}])
    const payload = contagem(pedido, [{ boa: 4 }])

    const juntos = await Promise.all(
      Array.from({ length: 4 }, () => confirmarRecebimento(payload))
    )
    expect(juntos.every((r) => r.ok)).toBe(true)
    expect(juntos.filter((r) => r.repetido)).toHaveLength(3)
    expect(await confirmarRecebimento(payload)).toMatchObject({ ok: true, repetido: true })
    // Mesma chave com outra contagem não pode passar por "já registrado".
    expect(
      await confirmarRecebimento({ ...payload, itens: [{ ...payload.itens[0], boa: 5 }] })
    ).toMatchObject({ ok: false })

    expect(await saldos()).toEqual({ "Preta M": 4 })
    expect((await ler(pedido.id)).itens[0].quantidadeRecebida).toBe(4)
    expect(await db.recebimento.count()).toBe(1)
    await conferirLivro()
  })

  it("duas pessoas contando a mesma caixa ao mesmo tempo: só uma entra", async () => {
    const pedido = await novoPedido([{}])
    const respostas = await Promise.all([
      confirmarRecebimento(contagem(pedido, [{ boa: 4 }])),
      confirmarRecebimento(contagem(pedido, [{ boa: 4 }])),
    ])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(await saldos()).toEqual({ "Preta M": 4 })
    await conferirLivro()
  })

  it("dois pedidos do mesmo modelo ao mesmo tempo criam um produto só e somam", async () => {
    const a = await novoPedido([{}])
    const b = await novoPedido([{ cor: "preta" }])
    const respostas = await Promise.all([
      confirmarRecebimento(contagem(a, [{ boa: 10 }])),
      confirmarRecebimento(contagem(b, [{ boa: 10 }])),
    ])
    expect(respostas.every((r) => r.ok)).toBe(true)
    expect(await db.produto.count()).toBe(1)
    expect(await saldos()).toEqual({ "Preta M": 20 })
    await conferirLivro()
  })

  it("receber e cancelar ao mesmo tempo: vale um dos dois, nunca os dois", async () => {
    const pedido = await novoPedido([{}])
    const [recebeu, cancelou] = await Promise.all([
      confirmarRecebimento(contagem(pedido, [{ boa: 10 }])),
      cancelarPedido(pedido.id),
    ])
    expect(recebeu.ok).not.toBe(cancelou.ok)
    expect(await db.recebimento.count()).toBe(recebeu.ok ? 1 : 0)
  })

  it.each<[string, Contado]>([
    ["negativa", { boa: -1 }],
    ["fracionária", { boa: 1.5 }],
    ["zerada", { boa: 0 }],
    ["avariada negativa", { boa: 2, avariada: -1, motivoAvaria: "TESTE" }],
    ["com avaria sem motivo", { boa: 2, avariada: 1 }],
    ["com motivo em branco", { boa: 2, avariada: 1, motivoAvaria: "  " }],
  ])("recusa contagem %s", async (_, contado) => {
    const pedido = await novoPedido([{}])
    expect(await confirmarRecebimento(contagem(pedido, [contado]))).toMatchObject({
      ok: false,
    })
    expect(await db.recebimento.count()).toBe(0)
    expect(await db.movimentacaoEstoque.count()).toBe(0)
  })

  it("recusa item de outro pedido, item repetido e chave de outro pedido", async () => {
    const outro = await novoPedido([{}])
    const pedido = await novoPedido([{}])
    const valida = contagem(pedido, [{ boa: 1 }])

    const [item] = valida.itens
    const alheio = { ...item, itemId: outro.itens[0].id }
    for (const itens of [[alheio], [item, alheio], [item, { ...alheio, boa: 0 }], [item, item]]) {
      expect(await confirmarRecebimento({ ...valida, itens })).toMatchObject({ ok: false })
    }
    expect(await db.recebimento.count()).toBe(0)

    expect(await confirmarRecebimento(valida)).toMatchObject({ ok: true })
    expect(
      await confirmarRecebimento({
        ...contagem(outro, [{ boa: 1 }]),
        chaveIdempotencia: valida.chaveIdempotencia,
      })
    ).toMatchObject({ ok: false })
    expect(await db.recebimento.count()).toBe(1)
  })

  it("reconhece a cor da variação em outra grafia, sem renomear a que existe", async () => {
    const produto = await criarProduto({
      usuarioId: admin.id,
      modeloId,
      variacoes: [{ cor: "Bordô", tamanho: "M", quantidade: 1 }],
    })
    const pedido = await novoPedido([
      { cor: " BORDO" },
      { cor: "bordo", tamanho: "G", quantidadePedida: 2 },
    ])
    expect(pedido.itens.map((i) => i.cor)).toEqual(["Bordô", "Bordô"])
    await confirmarRecebimento(contagem(pedido, [{ boa: 10 }, { boa: 2 }]))

    expect(await saldos()).toEqual({ "Bordô M": 11, "Bordô G": 2 })
    expect(await db.variacao.count({ where: { produtoId: produto.id } })).toBe(2)
    await conferirLivro()
  })

  it("avisa quando nasce um produto sem preço de venda", async () => {
    const pedido = await novoPedido([{}], { precoVendaSugerido: "" })
    expect(await confirmarRecebimento(contagem(pedido, [{ boa: 1 }]))).toMatchObject({
      ok: true,
      message: expect.stringContaining("sem preço de venda"),
    })
  })
})

describe("quem não pode", () => {
  it("operador não cria, recebe, cancela nem encerra; anônimo vai para o login", async () => {
    const pedido = await novoPedido([{}])
    const tentativas = [
      () => enviarPedido([{}]),
      () => confirmarRecebimento(contagem(pedido, [{ boa: 1 }])),
      () => iniciarProducao(pedido.id),
      () => cancelarPedido(pedido.id),
      () => encerrarComFalta(pedido.id, "TESTE"),
    ]

    comoUsuario(await criarUsuario({ papel: "OPERADOR" }))
    for (const tentar of tentativas) {
      expect(await tentar()).toEqual({ ok: false, message: SEM_PERMISSAO })
    }
    semSessao()
    for (const tentar of tentativas) {
      await expect(tentar()).rejects.toMatchObject({ url: "/login" })
    }
    expect(await db.pedidoProducao.findMany()).toMatchObject([{ status: "ENCOMENDADO" }])
    expect(await db.recebimento.count()).toBe(0)
  })

  it("custo do pedido não sai para quem não pode ver", async () => {
    await novoPedido([{ precoUnitario: "27,53" }])
    expect(JSON.stringify(await consultarPedidos("ADMIN"))).toContain("2753")
    const [pedido] = await consultarPedidos("OPERADOR")
    expect(pedido).not.toHaveProperty("valorTotal")
    expect(pedido.itens[0]).not.toHaveProperty("preco")
    expect(JSON.stringify(pedido)).not.toMatch(/2753|2000/)
  })
})
