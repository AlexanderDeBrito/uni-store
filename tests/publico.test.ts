import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GET as saude } from "@/app/api/health/route"
import { db } from "@/lib/db"
import { MUITOS_ENVIOS } from "@/lib/envio-publico"
import { proxy } from "@/proxy"
import { criarReserva } from "@/server/reservas"
import { criarSolicitacao } from "@/server/solicitacoes"
import { definirIp } from "./helpers/cabecalhos"
import {
  criarCongregacao,
  criarEvento,
  criarProduto,
  criarUsuario,
  gerarCpf,
} from "./helpers/fabricas"

const GENERICA = "Não foi possível enviar. Tente novamente."

let evento: Awaited<ReturnType<typeof criarEvento>>
let liberada: string
let foraDoEvento: string

beforeEach(async () => {
  const { variacoes } = await criarProduto({
    usuarioId: (await criarUsuario()).id,
    variacoes: [
      { cor: "Preta", tamanho: "M", quantidade: 20 },
      { cor: "Preta", tamanho: "G", quantidade: 20 },
    ],
  })
  liberada = variacoes[0].id
  foraDoEvento = variacoes[1].id
  evento = await criarEvento([liberada])
})

afterEach(() => {
  vi.restoreAllMocks()
})

const reserva = (
  variacaoId: string,
  { cpf, quantidade = 1 }: { cpf?: string; quantidade?: number } = {}
) => ({
  eventoId: evento.id,
  nome: "TESTE Cliente",
  telefone: "11900000000",
  cpf,
  itens: [{ variacaoId, quantidade }],
})
const presas = async () =>
  (await db.variacao.aggregate({ _sum: { estoqueReservado: true } }))._sum
    .estoqueReservado

describe("criarReserva", () => {
  it("aceita peça do evento, com CPF válido, e prende o estoque", async () => {
    const res = await criarReserva(reserva(liberada, { cpf: gerarCpf() }))
    expect(res).toMatchObject({ ok: true, codigo: "R-0001" })
    expect(await presas()).toBe(1)
  })

  it("recusa peça fora do evento sem prender estoque", async () => {
    const misturada = reserva(liberada)
    misturada.itens.push({ variacaoId: foraDoEvento, quantidade: 1 })
    for (const dados of [reserva(foraDoEvento), misturada]) {
      expect(await criarReserva(dados)).toEqual({
        ok: false,
        message: "Há uma peça que não pertence a este evento.",
      })
    }
    expect(await db.reserva.count()).toBe(0)
    expect(await presas()).toBe(0)
  })

  it("recusa CPF inválido", async () => {
    const res = await criarReserva(reserva(liberada, { cpf: "12345678900" }))
    expect(res).toEqual({ ok: false, message: "CPF inválido" })
    expect(await db.reserva.count()).toBe(0)
  })

  it("falta de estoque continua explicada", async () => {
    const res = await criarReserva(reserva(liberada, { quantidade: 21 }))
    expect(res.message).toContain("Disponível: 20")
  })

  it("limita 10 envios por IP e por evento", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await criarReserva(reserva(liberada))).ok).toBe(true)
    }
    expect(await criarReserva(reserva(liberada))).toEqual({
      ok: false,
      message: MUITOS_ENVIOS,
    })
    expect(await presas()).toBe(10)

    definirIp("198.51.100.20")
    expect((await criarReserva(reserva(liberada))).ok).toBe(true)
  })
})

describe("erro inesperado no formulário público", () => {
  it("vira mensagem genérica, com o detalhe só no log", async () => {
    const congregacao = await criarCongregacao()
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(db, "$transaction").mockRejectedValue(new Error("TESTE interno"))

    expect(await criarReserva(reserva(liberada))).toEqual({
      ok: false,
      message: GENERICA,
    })
    expect(
      await criarSolicitacao({
        eventoId: evento.id,
        congregacaoId: congregacao.id,
        liderNome: "TESTE Líder",
        liderTelefone: "11900000000",
        itens: [{ pessoaNome: "TESTE Pessoa", variacaoId: liberada, quantidade: 1 }],
      })
    ).toEqual({ ok: false, message: GENERICA })
    expect(log).toHaveBeenCalledTimes(2)
  })
})

describe("GET /api/health", () => {
  it("diz ok", async () => {
    const res = await saude()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ db: "ok" })
  })

  it("com o banco fora, responde 503 sem detalhe", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(db, "$queryRaw").mockRejectedValue(new Error("TESTE host interno"))
    const res = await saude()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ db: "erro" })
  })
})

describe("proxy", () => {
  const passar = (
    url: string,
    init?: { method?: string; headers?: Record<string, string> }
  ) => proxy(new NextRequest(`http://localhost${url}`, init))
  const segue = (res: Response) => res.headers.get("x-middleware-next") === "1"

  it.each([
    "/login",
    "/r/teste",
    "/solicitacao/teste",
    "/pedido/teste",
    "/api/auth/session",
    "/api/health",
    "/api/arquivos/modelos/a.png",
  ])("%s é pública", (url) => {
    expect(segue(passar(url))).toBe(true)
  })

  it.each(["/", "/dashboard", "/pedidos", "/vendas/nova", "/rota-nova"])(
    "%s sem cookie vai para /login",
    (url) => {
      const res = passar(url)
      expect(res.status).toBe(303)
      expect(res.headers.get("location")).toBe("http://localhost/login")
    }
  )

  it("enviar arquivo sem cookie é recusado", () => {
    expect(passar("/api/arquivos/modelos/a.png", { method: "PUT" }).status).toBe(401)
  })

  it("com cookie de sessão (HTTPS ou não, inteiro ou em partes) segue", () => {
    const comCookie = (cookie: string) =>
      segue(passar("/dashboard", { headers: { cookie } }))
    expect(comCookie("authjs.session-token=x")).toBe(true)
    expect(comCookie("__Secure-authjs.session-token=x")).toBe(true)
    expect(comCookie("__Secure-authjs.session-token.0=x")).toBe(true)
    expect(comCookie("outro=x")).toBe(false)
  })
})
