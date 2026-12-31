import type { StatusSolicitacao } from "@prisma/client"
import { beforeEach, describe, expect, it } from "vitest"
import { SEM_PERMISSAO } from "@/lib/auth"
import {
  celulaDeTexto,
  consolidadoEmTexto,
  consultarConsolidado,
  previaDoPedido,
} from "@/lib/consolidado-solicitacoes"
import { db } from "@/lib/db"
import {
  SEM_CONTA,
  SOLICITACOES_POR_PAGINA,
  consultarSolicitacoes,
  opcoesDeFiltro,
  type FiltrosDeSolicitacao,
} from "@/lib/solicitacoes-consulta"
import { gerarPedidoDeSolicitacoes } from "@/server/solicitacoes"
import {
  criarCongregacao,
  criarEvento,
  criarModelo,
  criarProduto,
  criarUsuario,
} from "./helpers/fabricas"
import { comoUsuario } from "./helpers/sessao"

let admin: Awaited<ReturnType<typeof criarUsuario>>
let evento: Awaited<ReturnType<typeof criarEvento>>
let outroEvento: Awaited<ReturnType<typeof criarEvento>>
let norte: Awaited<ReturnType<typeof criarCongregacao>>
let sul: Awaited<ReturnType<typeof criarCongregacao>>
let produto: Awaited<ReturnType<typeof criarProduto>>
let sequencia: number

beforeEach(async () => {
  sequencia = 0
  admin = await criarUsuario({ papel: "ADMIN" })
  norte = await criarCongregacao()
  sul = await criarCongregacao()
  produto = await criarProduto({
    usuarioId: admin.id,
    custoReferencia: 1234,
    variacoes: [
      { cor: "Preta", tamanho: "G", quantidade: 0 },
      { cor: "Preta", tamanho: "M", quantidade: 0 },
      { cor: "Branca", tamanho: "M", quantidade: 0 },
    ],
  })
  evento = await criarEvento(produto.variacoes.map((v) => v.id))
  outroEvento = await criarEvento()
})

/** `itens`: índice da variação e quantidade. */
async function criar(
  dados: {
    status?: StatusSolicitacao
    congregacaoId?: string
    eventoId?: string
    criadoEm?: string
    conta?: number
    liderNome?: string
    itens?: [number, number][]
  } = {}
) {
  const { status, conta, criadoEm, itens = [[0, 1]] } = dados
  const n = ++sequencia
  return db.solicitacao.create({
    data: {
      codigo: `S-${String(n).padStart(4, "0")}`,
      eventoId: dados.eventoId ?? evento.id,
      congregacaoId: dados.congregacaoId ?? norte.id,
      liderNome: dados.liderNome ?? "TESTE Líder",
      status,
      criadoEm: criadoEm && new Date(criadoEm),
      ...(conta && {
        googleSub: `teste-${conta}`,
        solicitanteNome: `TESTE Conta ${conta}`,
        solicitanteEmail: `teste-conta-${conta}@exemplo.test`,
      }),
      itens: {
        create: itens.map(([v, quantidade]) => ({
          pessoaNome: "TESTE Pessoa",
          variacaoId: produto.variacoes[v].id,
          quantidade,
        })),
      },
    },
  })
}

const achar = async (filtros: FiltrosDeSolicitacao) =>
  (await consultarSolicitacoes("ADMIN", filtros)).linhas.map((l) => l.codigo).sort()

describe("filtros", () => {
  it("campanha, setor, congregação, status, responsável e combinação", async () => {
    const primeira = await criar({ conta: 1 })
    await criar({ conta: 1, eventoId: outroEvento.id, congregacaoId: sul.id })
    await criar({ conta: 2, congregacaoId: sul.id, status: "APROVADA" })
    await criar({ status: "CANCELADA" })

    expect(await achar({})).toEqual(["S-0001", "S-0002", "S-0003", "S-0004"])
    expect(await achar({ evento: outroEvento.id })).toEqual(["S-0002"])
    expect(await achar({ setor: sul.setorId })).toEqual(["S-0002", "S-0003"])
    expect(await achar({ congregacao: norte.id })).toEqual(["S-0001", "S-0004"])
    expect(await achar({ status: "APROVADA" })).toEqual(["S-0003"])
    expect(await achar({ responsavel: primeira.id })).toEqual(["S-0001", "S-0002"])
    expect(await achar({ responsavel: SEM_CONTA })).toEqual(["S-0004"])
    expect(
      await achar({ evento: evento.id, setor: sul.setorId, status: "APROVADA", q: "conta 2" })
    ).toEqual(["S-0003"])
    // Setor e congregação que não combinam: nada, em vez de ignorar um dos dois.
    expect(await achar({ setor: sul.setorId, congregacao: norte.id })).toEqual([])
    // Valor inventado na URL não derruba nem abre o filtro de quem enviou.
    expect(await achar({ responsavel: "nao-existe" })).toEqual([])
    expect(await achar({ status: "toString", de: "ontem", pagina: "x" })).toHaveLength(4)

    const { responsaveis } = await opcoesDeFiltro()
    expect(responsaveis.map((r) => r.id)).toEqual([
      primeira.id,
      expect.any(String),
      SEM_CONTA,
    ])
    expect(responsaveis).toHaveLength(3)
  })

  it("busca por protocolo, líder, conta, e-mail e congregação", async () => {
    await criar({ liderNome: "TESTE Fulana" })
    await criar({ conta: 7, congregacaoId: sul.id })
    expect(await achar({ q: "s-0001" })).toEqual(["S-0001"])
    expect(await achar({ q: " fulana " })).toEqual(["S-0001"])
    expect(await achar({ q: "teste-conta-7@" })).toEqual(["S-0002"])
    expect(await achar({ q: "conta 7" })).toEqual(["S-0002"])
    expect(await achar({ q: sul.nome.toUpperCase() })).toEqual(["S-0002"])
    expect(await achar({ q: "nada disso" })).toEqual([])
  })

  it("o período é o dia inteiro em São Paulo", async () => {
    // Dia 10 em São Paulo vai das 03:00Z do dia 10 até 02:59:59.999Z do dia 11.
    await criar({ criadoEm: "2030-01-10T02:59:59.999Z" })
    await criar({ criadoEm: "2030-01-10T03:00:00.000Z" })
    await criar({ criadoEm: "2030-01-11T02:59:59.999Z" })
    await criar({ criadoEm: "2030-01-11T03:00:00.000Z" })
    expect(await achar({ de: "2030-01-10", ate: "2030-01-10" })).toEqual(["S-0002", "S-0003"])
    expect(await achar({ de: "2030-01-11" })).toEqual(["S-0004"])
    expect(await achar({ ate: "2030-01-09" })).toEqual(["S-0001"])
  })

  it("pagina sem repetir nem pular, e os números são do filtro inteiro", async () => {
    const total = SOLICITACOES_POR_PAGINA + 5
    for (let i = 0; i < total; i++) {
      await criar({ status: "APROVADA", criadoEm: "2030-01-10T12:00:00Z", itens: [[0, 2]] })
    }
    const vistas = new Set<string>()
    for (const pagina of ["1", "2"]) {
      const r = await consultarSolicitacoes("ADMIN", { pagina })
      expect(r).toMatchObject({
        quantidade: total,
        paginas: 2,
        resumo: { pedidos: total, pessoas: total, aProduzir: total * 2 },
      })
      for (const l of r.linhas) vistas.add(l.codigo)
    }
    expect(vistas.size).toBe(total)
    expect((await consultarSolicitacoes("ADMIN", { pagina: "99" })).pagina).toBe(2)
  })
})

describe("o que cada papel vê", () => {
  it("conversão e pagamento; operador sem custo, nome da equipe nem link de edição", async () => {
    const lote = await db.pedidoProducao.create({
      data: {
        identificacao: "TESTE Lote secreto",
        dataPedido: new Date(),
        dataPrevisaoEntrega: new Date(),
        precoPorPeca: 1234,
      },
    })
    const venda = await db.venda.create({
      data: {
        clienteNome: "TESTE",
        formaPagamento: "PIX",
        total: 9000,
        lucroTotal: 6532,
        pagamentos: {
          create: [
            { forma: "PIX", valor: 5000 },
            { forma: "DINHEIRO", valor: 4000 },
          ],
        },
      },
    })
    const { id } = await criar({ status: "ATENDIDA" })
    await db.solicitacao.update({
      where: { id },
      data: {
        pedidoProducaoId: lote.id,
        vendaId: venda.id,
        formaPagamento: "CARTAO",
        historico: { create: { autor: "EQUIPE", usuarioId: admin.id, descricao: "TESTE" } },
      },
    })
    await criar({ status: "APROVADA" })
    await criar({ status: "ATENDIDA" })

    const ver = async (papel: "ADMIN" | "OPERADOR") =>
      (await consultarSolicitacoes(papel, {})).linhas.sort((a, b) =>
        a.codigo.localeCompare(b.codigo)
      )
    const doAdmin = await ver("ADMIN")
    expect(doAdmin[0]).toMatchObject({
      pagamentoPretendido: "Cartão",
      producao: "TESTE Lote secreto",
      venda: { editarEm: `/vendas/${venda.id}/editar` },
      historico: [{ quem: admin.nome }],
    })
    expect(doAdmin[0].pagamento).toMatch(/Pago.*90,00.*Pix.*50,00.*Dinheiro.*40,00/)
    expect(doAdmin[1].pagamento).toContain("Ainda não pago")
    expect(doAdmin[2].pagamento).toContain("sem venda")

    const doOperador = await ver("OPERADOR")
    expect(doOperador[0]).toMatchObject({
      producao: "Incluído na produção",
      venda: { editarEm: null },
      historico: [{ quem: "Equipe" }],
    })
    expect(JSON.stringify(doOperador)).not.toMatch(/1234|6532|secreto|custo|lucro/i)
    expect(JSON.stringify(doOperador)).not.toContain(admin.nome)
  })
})

describe("consolidado", () => {
  const consolidar = (filtros: { setorId?: string; congregacaoId?: string } = {}) =>
    consultarConsolidado({ eventoId: evento.id, ...filtros })

  it("soma por modelo, cor e tamanho, cada estado na sua coluna, sem cancelado", async () => {
    await criar({ status: "APROVADA", itens: [[0, 2], [1, 3]] })
    await criar({ status: "APROVADA", congregacaoId: sul.id, itens: [[0, 4], [0, 1]] })
    await criar({ status: "ABERTA", itens: [[0, 5]] })
    await criar({ status: "EM_PRODUCAO", itens: [[2, 6]] })
    await criar({ status: "PRONTA", itens: [[2, 7]] })
    const entregue = await criar({ status: "ATENDIDA", itens: [[1, 8]] })
    await db.solicitacaoItem.updateMany({
      where: { solicitacaoId: entregue.id },
      data: { quantidadeEntregue: 6 },
    })
    await criar({ status: "CANCELADA", itens: [[0, 100]] })
    await criar({ status: "APROVADA", eventoId: outroEvento.id, itens: [[0, 100]] })

    const nada = { aProduzir: 0, recebido: 0, emProducao: 0, pronto: 0, entregue: 0 }
    const total = { aProduzir: 10, recebido: 5, emProducao: 6, pronto: 7, entregue: 6 }
    const r = await consolidar()
    expect(r.total).toEqual(total)
    expect(r.modelos).toHaveLength(1)
    expect(r.modelos[0]).toMatchObject({ semModelo: false, total })
    // Cor em ordem alfabética, tamanho na ordem da grade.
    expect(r.modelos[0].linhas).toEqual([
      { cor: "Branca", tamanho: "M", quantidades: { ...nada, emProducao: 6, pronto: 7 } },
      { cor: "Preta", tamanho: "M", quantidades: { ...nada, aProduzir: 3, entregue: 6 } },
      { cor: "Preta", tamanho: "G", quantidades: { ...nada, aProduzir: 7, recebido: 5 } },
    ])

    expect((await consolidar({ setorId: sul.setorId })).total.aProduzir).toBe(5)
    expect((await consolidar({ congregacaoId: norte.id })).total.aProduzir).toBe(5)
    // O indicador da lista e a prévia do pedido falam o mesmo número.
    const { resumo } = await consultarSolicitacoes("ADMIN", { evento: evento.id })
    expect(resumo.aProduzir).toBe(10)
    expect((await previaDoPedido(evento.id)).totalPecas).toBe(10)
  })

  it("junta produtos do mesmo modelo e marca o que não tem modelo", async () => {
    const modelo = await criarModelo()
    const [a, b, solto] = [
      await criarProduto({ usuarioId: admin.id, modeloId: modelo.id, variacoes: [{ cor: "Azul", tamanho: "P", quantidade: 0 }] }),
      await criarProduto({ usuarioId: admin.id, modeloId: modelo.id, variacoes: [{ cor: "Azul", tamanho: "P", quantidade: 0 }] }),
      await criarProduto({ usuarioId: admin.id, variacoes: [{ cor: "", tamanho: "", quantidade: 0 }] }),
    ]
    await db.produto.update({ where: { id: solto.id }, data: { modeloId: null } })
    const { id } = await criar({ status: "APROVADA", itens: [] })
    await db.solicitacaoItem.createMany({
      data: [a, b, solto].map((p) => ({
        solicitacaoId: id,
        pessoaNome: "TESTE",
        variacaoId: p.variacoes[0].id,
        quantidade: 2,
      })),
    })
    const { modelos } = await consolidar()
    const achado = modelos.find((m) => m.nome === modelo.nome)
    expect(achado?.linhas).toHaveLength(1)
    expect(achado?.total.aProduzir).toBe(4)
    expect(modelos.find((m) => m.semModelo)?.nome).toBe(solto.nome)
  })

  it("operador vê os números sem custo, e não gera pedido de produção", async () => {
    await criar({ status: "APROVADA" })
    expect(JSON.stringify(await consolidar())).not.toMatch(/1234|custo|preco/i)

    comoUsuario(await criarUsuario({ papel: "OPERADOR" }))
    expect(await gerarPedidoDeSolicitacoes({ ok: false }, new FormData())).toEqual({
      ok: false,
      message: SEM_PERMISSAO,
    })
    expect(await db.pedidoProducao.count()).toBe(0)
  })
})

describe("copiar a tabela", () => {
  it("neutraliza fórmula e não deixa o texto criar célula", () => {
    for (const perigo of ["=1+1", "+1", "-1", "@SUM(A1)", "  =1", "\t=1", "\n=1"]) {
      expect(celulaDeTexto(perigo)).toMatch(/^'[=+\-@]/)
    }
    expect(celulaDeTexto("a\tb\nc")).toBe("a b c")
    expect(celulaDeTexto("Preta - M")).toBe("Preta - M")
  })

  it("sai em colunas, com o total geral no fim", async () => {
    await db.modelo.updateMany({ data: { nome: "=TESTE()" } })
    await criar({ status: "APROVADA", itens: [[0, 2], [1, 3]] })
    const linhas = consolidadoEmTexto(
      await consultarConsolidado({ eventoId: evento.id })
    ).split("\n")
    expect(linhas).toEqual([
      "Modelo\tCor\tTamanho\tA produzir\tRecebido, sem aprovar\tEm produção\tPronto\tEntregue",
      "'=TESTE()\tPreta\tM\t3\t0\t0\t0\t0",
      "'=TESTE()\tPreta\tG\t2\t0\t0\t0\t0",
      "Total geral\t\t\t5\t0\t0\t0\t0",
    ])
  })
})
