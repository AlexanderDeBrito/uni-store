import type { Prisma } from "@prisma/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SEM_PERMISSAO } from "@/lib/auth"
import { formatarDataHora, paraCampoDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { linkDeReserva, linkDoLider } from "@/lib/links-do-evento"
import {
  RESERVA_INDISPONIVEL,
  fimDoEvento,
  normalizarTelefone,
  situacaoDaReserva,
} from "@/lib/reservas"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { registrarAjuste } from "@/server/estoque"
import { configurarLinkReserva, duplicarEvento, salvarEvento } from "@/server/eventos"
import {
  cancelarReserva,
  confirmarRetirada,
  criarReserva,
  editarReserva,
  marcarInadimplente,
} from "@/server/reservas"
import { criarVenda } from "@/server/vendas"
import { criarEvento, criarProduto, criarUsuario } from "./helpers/fabricas"
import { comoUsuario, semSessao } from "./helpers/sessao"

const HORA = 60 * 60 * 1000
const TELEFONE = "(00) 90000-0001"

let admin: Awaited<ReturnType<typeof criarUsuario>>
let operador: Awaited<ReturnType<typeof criarUsuario>>
let variacaoId: string

beforeEach(async () => {
  admin = await criarUsuario({ papel: "ADMIN" })
  operador = await criarUsuario({ papel: "OPERADOR" })
  const { variacoes } = await criarProduto({
    usuarioId: admin.id,
    variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 10 }],
  })
  variacaoId = variacoes[0].id
})

afterEach(() => vi.unstubAllEnvs())

const aberto = (dados: Partial<Prisma.EventoUncheckedCreateInput> = {}) =>
  criarEvento([variacaoId], { status: "ATIVO", reservaPublicada: true, ...dados })
const reservar = (eventoId: string, quantidade = 1, telefone = TELEFONE) =>
  criarReserva({
    eventoId,
    nome: "TESTE Cliente",
    telefone,
    itens: [{ variacaoId, quantidade }],
  })
const estoque = async () => {
  const v = await db.variacao.findUniqueOrThrow({ where: { id: variacaoId } })
  return [v.estoqueAtual, v.estoqueReservado]
}
const unica = () => db.reserva.findFirstOrThrow({ include: { itens: true } })
const vencer = () =>
  db.reserva.updateMany({ data: { expiraEm: new Date(Date.now() - 1000) } })

describe("quando o link de reserva aceita", () => {
  it("recusa despublicado, planejado, encerrado, fora do prazo e já acontecido", async () => {
    const ontem = new Date(Date.now() - 48 * HORA)
    const casos: [Partial<Prisma.EventoUncheckedCreateInput>, string][] = [
      [{ reservaPublicada: false }, "não está recebendo"],
      [{ status: "PLANEJADO" }, "ainda não abriram"],
      [{ status: "ENCERRADO" }, "encerrado"],
      [{ prazoReserva: new Date(Date.now() - 1000) }, "prazo para reservas terminou"],
      [{ dataInicio: ontem }, "encerrado"],
    ]
    for (const [dados, mensagem] of casos) {
      const res = await reservar((await aberto(dados)).id)
      expect(res, mensagem).toMatchObject({
        ok: false,
        message: expect.stringContaining(mensagem),
      })
    }
    expect(await db.reserva.count()).toBe(0)
    expect(await estoque()).toEqual([10, 0])
    const noPrazo = await aberto({ prazoReserva: new Date(Date.now() + HORA) })
    expect((await reservar(noPrazo.id)).ok).toBe(true)
  })

  it("inexistente e não publicado respondem igual", async () => {
    const fechado = await aberto({ reservaPublicada: false })
    expect(await reservar("nao-existe")).toEqual(await reservar(fechado.id))
    expect(situacaoDaReserva(null)).toEqual(RESERVA_INDISPONIVEL)
    expect(situacaoDaReserva(fechado)).toEqual(RESERVA_INDISPONIVEL)
  })

  it("a equipe vê, por link, o que falta para abrir", async () => {
    const novo = await criarEvento([variacaoId])
    expect(linkDeReserva(novo, 1).estado).toBe("NAO_PUBLICADO")
    expect(linkDoLider(novo, 1).estado).toBe("NAO_PUBLICADO")
    const planejado = await aberto({ status: "PLANEJADO" })
    expect(linkDeReserva(planejado, 1)).toMatchObject({
      estado: "FECHADO",
      texto: expect.stringContaining("ainda está Planejado"),
    })
    const ativo = await aberto({ reservaMaxPecas: 3, reservaExpiraHoras: 48 })
    expect(linkDeReserva(ativo, 0).texto).toContain("sem peças")
    expect(linkDeReserva(ativo, 1)).toMatchObject({ estado: "ABERTO" })
    expect(linkDeReserva(ativo, 1).texto).toMatch(/3 peça.*48 h/)
  })
})

describe("limite por telefone", () => {
  it("soma as reservas em aberto do mesmo telefone, escrito de outro jeito", async () => {
    const evento = await aberto({ reservaMaxPecas: 3 })
    expect((await reservar(evento.id, 4)).message).toContain("3 peça")
    expect((await reservar(evento.id, 2)).ok).toBe(true)
    const recusa = await reservar(evento.id, 2, "+55 00 90000 0001")
    expect(recusa.ok).toBe(false)
    expect((await reservar(evento.id, 1, "00900000001")).ok).toBe(true)
    // Outro telefone e outro evento têm a sua própria conta.
    expect((await reservar(evento.id, 3, "00900000002")).ok).toBe(true)
    expect((await reservar((await aberto({ reservaMaxPecas: 3 })).id, 3)).ok).toBe(true)
  })

  it("a cancelada devolve o direito", async () => {
    const evento = await aberto({ reservaMaxPecas: 2 })
    await reservar(evento.id, 2)
    comoUsuario(admin)
    expect((await cancelarReserva((await unica()).id)).ok).toBe(true)
    expect((await reservar(evento.id, 2)).ok).toBe(true)
  })

  it("duas simultâneas não passam juntas", async () => {
    const evento = await aberto({ reservaMaxPecas: 3 })
    const respostas = await Promise.all([reservar(evento.id, 2), reservar(evento.id, 2)])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(await estoque()).toEqual([10, 2])
  })

  it("simultâneas em eventos diferentes ganham códigos diferentes", async () => {
    const eventos = [await aberto(), await aberto(), await aberto()]
    const respostas = await Promise.all(eventos.map((e) => reservar(e.id)))
    expect(respostas.map((r) => r.ok)).toEqual([true, true, true])
    expect(new Set(respostas.map((r) => r.reserva?.codigo)).size).toBe(3)
  })

  it("normaliza o telefone e recusa o que não tem DDD", () => {
    for (const t of ["(11) 90000-0000", "+55 11 90000-0000", "011900000000"]) {
      expect(normalizarTelefone(t)).toBe("11900000000")
    }
    // DDD 55 não é código do país.
    expect(normalizarTelefone("(55) 90000-0000")).toBe("55900000000")
    for (const t of ["", "90000-0000", "abcdefgh"]) expect(normalizarTelefone(t)).toBe("")
  })
})

describe("validade", () => {
  it("vale as horas do evento, e nunca passa do fim dele", async () => {
    const antes = Date.now()
    const evento = await aberto({ reservaExpiraHoras: 48 })
    const { reserva } = await reservar(evento.id)
    const { expiraEm } = await unica()
    expect(expiraEm?.getTime()).toBeGreaterThanOrEqual(antes + 48 * HORA)
    expect(reserva?.validaAte).toBe(formatarDataHora(expiraEm as Date))

    const semHoras = await aberto()
    const outra = await reservar(semHoras.id)
    expect(outra.reserva?.validaAte).toBe(formatarDataHora(fimDoEvento(semHoras)))
  })

  it("vencida devolve as peças uma vez só, mesmo em chamadas simultâneas", async () => {
    const evento = await aberto({ reservaExpiraHoras: 1 })
    await reservar(evento.id, 3)
    // Outra reserva em aberto: se liberasse em dobro, comeria as peças dela.
    await vencer()
    await reservar((await aberto()).id, 4, "00900000009")
    await db.reserva.updateMany({
      where: { eventoId: evento.id },
      data: { status: "RESERVADA", encerradaEm: null },
    })
    await db.variacao.update({ where: { id: variacaoId }, data: { estoqueReservado: 7 } })

    const encerradas = await Promise.all(
      Array.from({ length: 4 }, () => liberarReservasVencidas())
    )
    expect(encerradas.reduce((a, b) => a + b)).toBe(1)
    expect(await liberarReservasVencidas()).toBe(0)
    expect(await estoque()).toEqual([10, 4])
    const expirada = await db.reserva.findFirstOrThrow({ where: { eventoId: evento.id } })
    expect(expirada.status).toBe("EXPIRADA")
    expect(expirada.encerradaEm).toBeInstanceOf(Date)
  })

  it("expirar e cancelar ao mesmo tempo também libera uma vez só", async () => {
    await reservar((await aberto()).id, 3)
    await reservar((await aberto()).id, 4)
    const alvo = await db.reserva.findFirstOrThrow({ where: { codigo: "R-0001" } })
    comoUsuario(admin)
    const respostas = await Promise.all([
      cancelarReserva(alvo.id),
      marcarInadimplente(alvo.id),
      cancelarReserva(alvo.id),
    ])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(await estoque()).toEqual([10, 4])
  })

  it("evento passado sem prazo próprio vira não retirada; o de hoje ainda vale", async () => {
    const evento = await aberto()
    await reservar(evento.id, 2)
    await db.evento.update({ where: { id: evento.id }, data: { dataInicio: new Date() } })
    expect(await liberarReservasVencidas()).toBe(0)
    await db.evento.update({
      where: { id: evento.id },
      data: { dataInicio: new Date(Date.now() - 48 * HORA) },
    })
    expect(await liberarReservasVencidas()).toBe(1)
    expect((await unica()).status).toBe("INADIMPLENTE")
    expect(await estoque()).toEqual([10, 0])
  })

  it("expirada não pode ser retirada, alterada nem cancelada", async () => {
    await reservar((await aberto({ reservaExpiraHoras: 1 })).id, 2)
    await vencer()
    const { id, itens } = await unica()
    comoUsuario(admin)
    for (const agir of [
      () => confirmarRetirada(id, [{ forma: "PIX", valor: 10000 }]),
      () => editarReserva(id, [{ itemId: itens[0].id, quantidade: 1 }]),
      () => cancelarReserva(id),
    ]) {
      expect(await agir()).toMatchObject({
        ok: false,
        message: expect.stringContaining("Expirada"),
      })
    }
    expect((await unica()).status).toBe("EXPIRADA")
    expect(await db.venda.count()).toBe(0)
    expect(await estoque()).toEqual([10, 0])
  })

  it("venda, ajuste e nova reserva já contam com a peça da vencida", async () => {
    const evento = await aberto({ reservaExpiraHoras: 1 })
    comoUsuario(admin)
    const ajustar = () => {
      const dados = new FormData()
      for (const [nome, valor] of Object.entries({
        variacaoId,
        tipo: "AJUSTE_SAIDA",
        quantidade: "1",
        observacao: "TESTE",
      })) {
        dados.set(nome, valor)
      }
      return registrarAjuste({ ok: false }, dados)
    }
    const vender = () =>
      criarVenda({
        nome: "TESTE Cliente",
        formaPagamento: "PIX",
        itens: [{ variacaoId, quantidade: 1 }],
      })
    for (const agir of [ajustar, vender, () => reservar(evento.id, 1)]) {
      const [saldo] = await estoque()
      expect((await reservar(evento.id, saldo)).ok).toBe(true)
      await vencer()
      expect((await agir()).ok).toBe(true)
    }
  })
})

describe("retirada", () => {
  it("vira uma venda só com dois cliques, e a reserva aponta para ela", async () => {
    await reservar((await aberto()).id, 2)
    const { id } = await unica()
    comoUsuario(operador)
    const retirar = () => confirmarRetirada(id, [{ forma: "PIX", valor: 10000 }])
    const respostas = await Promise.all([retirar(), retirar()])
    expect(respostas.filter((r) => r.ok)).toHaveLength(1)
    expect(await db.venda.count()).toBe(1)
    const reserva = await unica()
    expect(reserva).toMatchObject({ status: "RETIRADA", encerradaEm: null })
    expect(reserva.vendaId).not.toBeNull()
    expect(await estoque()).toEqual([8, 0])
  })

  it("paga tudo em dinheiro: vale o preço de dinheiro do dia da reserva", async () => {
    const { produtoId } = await db.variacao.findUniqueOrThrow({ where: { id: variacaoId } })
    const mudarPreco = (precoDinheiro: number) =>
      db.produto.update({ where: { id: produtoId }, data: { precoDinheiro } })
    await mudarPreco(4500)
    await reservar((await aberto()).id, 2)
    await mudarPreco(3000)
    const { id } = await unica()
    comoUsuario(operador)

    expect(await confirmarRetirada(id, [{ forma: "DINHEIRO", valor: 10000 }])).toMatchObject({ ok: false })
    expect(await confirmarRetirada(id, [{ forma: "DINHEIRO", valor: 9000 }])).toMatchObject({ ok: true })
    expect(await db.venda.findFirstOrThrow({ include: { itens: true } })).toMatchObject({
      total: 9000,
      lucroTotal: 5000,
      itens: [{ precoUnitario: 4500 }],
    })
  })

  it("recusa quantidade negativa ou quebrada na edição", async () => {
    await reservar((await aberto()).id, 2)
    const { id, itens } = await unica()
    comoUsuario(admin)
    for (const quantidade of [-1, 1.5]) {
      expect((await editarReserva(id, [{ itemId: itens[0].id, quantidade }])).ok).toBe(false)
    }
    expect(await estoque()).toEqual([10, 2])
  })
})

describe("configurar os links", () => {
  const configurar = (eventoId: string, campos: Record<string, string> = {}) => {
    const dados = new FormData()
    for (const [nome, valor] of Object.entries({
      eventoId,
      dataInicio: "2030-01-15",
      status: "ATIVO",
      ...campos,
    })) {
      dados.set(nome, valor)
    }
    return configurarLinkReserva({ ok: false }, dados)
  }

  it.each(["UTC", "America/Sao_Paulo"])(
    "o prazo é lido e mostrado em São Paulo com o servidor em %s",
    async (fuso) => {
      vi.stubEnv("TZ", fuso)
      expect(new Date().getTimezoneOffset()).toBe(fuso === "UTC" ? 0 : 180)
      comoUsuario(admin)
      const { id } = await aberto()
      expect(await configurar(id, { prazoReserva: "2030-01-10T18:00" })).toMatchObject({
        ok: true,
      })
      const evento = await db.evento.findUniqueOrThrow({ where: { id } })
      expect(evento.prazoReserva).toEqual(new Date("2030-01-10T21:00:00Z"))
      expect(paraCampoDataHora(evento.prazoReserva)).toBe("2030-01-10T18:00")
      expect(fimDoEvento(evento)).toEqual(new Date("2030-01-16T02:59:59.999Z"))

      const publicado = { ...evento, reservaPublicada: true }
      expect(situacaoDaReserva(publicado, new Date("2030-01-10T20:59:59Z")).aberta).toBe(true)
      expect(situacaoDaReserva(publicado, new Date("2030-01-10T21:00:00Z"))).toMatchObject({
        aberta: false,
        texto: expect.stringMatching(/10\/01\/2030.*18:00/),
      })
    }
  )

  it("recusa término antes do início e aceita no mesmo dia", async () => {
    comoUsuario(admin)
    const { id } = await aberto()
    const antes = await db.evento.findUniqueOrThrow({ where: { id } })

    expect(await configurar(id, { dataFim: "2030-01-14" })).toMatchObject({
      ok: false,
      message: expect.stringMatching(/término/),
    })
    expect(await db.evento.findUniqueOrThrow({ where: { id } })).toEqual(antes)

    expect((await configurar(id, { dataFim: "2030-01-15" })).ok).toBe(true)
  })

  it("grava publicação e limites, e recusa valor inválido", async () => {
    comoUsuario(admin)
    const { id } = await criarEvento([variacaoId])
    const limites = { reservaPublicada: "on", reservaMaxPecas: "3", reservaExpiraHoras: "48" }
    const invalidos: Record<string, string>[] = [
      { reservaMaxPecas: "0" },
      { reservaMaxPecas: "1.5" },
      { reservaExpiraHoras: "-1" },
      { reservaExpiraHoras: "x" },
      { prazoReserva: "ontem" },
    ]
    for (const campos of invalidos) {
      expect((await configurar(id, { ...limites, ...campos })).ok).toBe(false)
    }
    expect((await configurar(id, limites)).ok).toBe(true)
    expect(await db.evento.findUniqueOrThrow({ where: { id } })).toMatchObject({
      reservaPublicada: true,
      reservaMaxPecas: 3,
      reservaExpiraHoras: 48,
      pedidoPublicado: false,
    })

    comoUsuario(operador)
    expect(await configurar(id)).toEqual({ ok: false, message: SEM_PERMISSAO })
  })

  it("evento novo e cópia nascem planejados, com os dois links fechados", async () => {
    comoUsuario(admin)
    const dados = new FormData()
    dados.set("nome", "TESTE Novo")
    dados.set("dataInicio", "2030-01-15")
    await salvarEvento({ ok: false }, dados)
    const origem = await aberto({ pedidoPublicado: true, reservaMaxPecas: 3 })
    await duplicarEvento(origem.id)
    const novos = await db.evento.findMany({ where: { id: { not: origem.id } } })
    expect(novos).toHaveLength(2)
    for (const e of novos) {
      expect(e).toMatchObject({
        status: "PLANEJADO",
        reservaPublicada: false,
        pedidoPublicado: false,
      })
    }
    semSessao()
    expect((await reservar(novos[0].id)).message).toBe(RESERVA_INDISPONIVEL.texto)
  })
})
