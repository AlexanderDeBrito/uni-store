import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { obterUsuarioAtual } from "@/lib/auth"
import { db } from "@/lib/db"
import { montarNavegacao } from "@/lib/navegacao"
import { montarOnboarding } from "@/lib/onboarding"
import { posicionar, type Caixa } from "@/lib/onboarding-posicao"
import { encerrarOnboarding } from "@/server/onboarding"
import { criarUsuario } from "./helpers/fabricas"
import { RAIZ } from "./helpers/migrations"
import { comoUsuario } from "./helpers/sessao"

const PAPEIS = ["ADMIN", "OPERADOR"] as const

describe("passos", () => {
  it.each(PAPEIS)("%s só passa por telas do próprio menu", (papel) => {
    const menu = montarNavegacao(papel).flatMap((g) => g.itens.map((i) => i.href))
    const passos = montarOnboarding(papel)
    for (const { rota } of passos) {
      expect(menu.some((h) => rota === h || rota.startsWith(`${h}/`)), rota).toBe(true)
    }
    expect(passos[0]).toMatchObject({ rota: "/dashboard", alvos: [] })
    // Papel com dois textos para a mesma tela veria o passo repetido.
    expect(new Set(passos.map((p) => p.titulo)).size).toBe(passos.length)
  })

  it("todo alvo existe em alguma tela", () => {
    const src = path.join(RAIZ, "src")
    const telas = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => readFileSync(path.join(src, f), "utf8"))
      .join("\n")
    for (const alvo of PAPEIS.flatMap(montarOnboarding).flatMap((p) => p.alvos)) {
      expect(telas, alvo).toMatch(new RegExp(`\\b(data-)?tour="${alvo}"`))
    }
  })
})

describe("fim do onboarding", () => {
  it("guarda se a pessoa concluiu ou pulou, só no usuário dela", async () => {
    const [ana, bia] = [await criarUsuario(), await criarUsuario({ papel: "OPERADOR" })]

    comoUsuario(bia)
    expect(await obterUsuarioAtual()).toMatchObject({
      onboardingConcluidoEm: null,
      onboardingPuladoEm: null,
    })
    expect(await encerrarOnboarding("pulado")).toEqual({ ok: true })
    expect(await obterUsuarioAtual()).toMatchObject({
      onboardingConcluidoEm: null,
      onboardingPuladoEm: expect.any(Date),
    })

    // Reabriu e foi até o fim.
    expect(await encerrarOnboarding("concluido")).toEqual({ ok: true })
    expect(await obterUsuarioAtual()).toMatchObject({
      onboardingConcluidoEm: expect.any(Date),
    })
    expect(
      await db.usuario.findUniqueOrThrow({ where: { id: ana.id } })
    ).toMatchObject({ onboardingConcluidoEm: null, onboardingPuladoEm: null })
  })

  it("recusa valor que não existe", async () => {
    comoUsuario(await criarUsuario())
    expect(await encerrarOnboarding("xpto" as "pulado")).toMatchObject({ ok: false })
    expect(await obterUsuarioAtual()).toMatchObject({ onboardingPuladoEm: null })
  })
})

describe("lugar do cartão", () => {
  const cartao = { largura: 352, altura: 230 }
  const computador = { largura: 1280, altura: 800 }
  const celular = { largura: 375, altura: 667 }
  const casos: [string, Caixa, { largura: number; altura: number }][] = [
    ["menu lateral", { x: 0, y: 66, largura: 230, altura: 660 }, computador],
    ["botão no canto", { x: 1140, y: 32, largura: 110, altura: 32 }, computador],
    ["faixa larga", { x: 262, y: 130, largura: 986, altura: 170 }, computador],
    ["alvo no rodapé", { x: 12, y: 740, largura: 206, altura: 44 }, computador],
    ["botão do menu no celular", { x: 12, y: 8, largura: 32, altura: 32 }, celular],
    ["seção maior que o celular", { x: 16, y: 80, largura: 343, altura: 900 }, celular],
  ]

  it.each(casos)("%s: cartão inteiro na tela e fora do destaque", (_, alvo, tela) => {
    const lugar = posicionar(alvo, cartao, tela)
    const { x, y } = lugar.cartao
    expect(x).toBeGreaterThanOrEqual(0)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(x + cartao.largura).toBeLessThanOrEqual(tela.largura)
    expect(y + cartao.altura).toBeLessThanOrEqual(tela.altura)

    const d = lugar.destaque!
    const separado =
      x >= d.x + d.largura ||
      x + cartao.largura <= d.x ||
      y >= d.y + d.altura ||
      y + cartao.altura <= d.y
    expect(separado).toBe(true)
    expect(d.altura).toBeGreaterThan(20)
  })

  it("sem alvo, fica no centro", () => {
    expect(posicionar(null, cartao, computador)).toEqual({
      destaque: null,
      cartao: { x: 464, y: 285 },
    })
  })
})