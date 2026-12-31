import { describe, expect, it } from "vitest"
import { paraCampoData, parseDataLocal } from "@/lib/data"
import {
  digitadaParaIso,
  isoParaDigitada,
  mascararData,
} from "@/lib/data-digitada"
import { db } from "@/lib/db"
import { primeirosPassos } from "@/lib/primeiros-passos"
import { temaFixo } from "@/lib/tema"
import { mensagemDoCampo } from "@/lib/validacao-nativa"
import { z } from "@/lib/zod"
import {
  criarCongregacao,
  criarEvento,
  criarProduto,
  criarUsuario,
} from "./helpers/fabricas"

describe("tema das páginas públicas", () => {
  it("fica no claro nos links públicos e segue a escolha no painel", () => {
    expect(["/r/x", "/solicitacao/x", "/pedido/x"].map(temaFixo)).toEqual(["light", "light", "light"])
    expect(["/", "/login", "/reservas", "/solicitacoes", "/pedidos"].map(temaFixo).filter(Boolean)).toEqual([])
  })
})

describe("data digitada", () => {
  it("põe as barras conforme se digita", () => {
    expect(["2", "28", "281", "2812", "28122", "28122026", "281220269"].map((t) => mascararData(t))).toEqual([
      "2", "28", "28/1", "28/12", "28/12/2", "28/12/2026", "28/12/2026",
    ])
    expect(mascararData("1/")).toBe("01")
    expect(mascararData("01/2/")).toBe("01/02")
    expect(mascararData("281220261430", true)).toBe("28/12/2026 14:30")
  })

  it("vai e volta no formato que o servidor recebe", () => {
    expect(digitadaParaIso("03/02/2026")).toBe("2026-02-03")
    expect(digitadaParaIso("29/02/2028")).toBe("2028-02-29")
    expect(digitadaParaIso("28/12/2026 23:59", true)).toBe("2026-12-28T23:59")
    expect(isoParaDigitada("2026-02-03")).toBe("03/02/2026")
    expect(isoParaDigitada("2026-12-28T23:59")).toBe("28/12/2026 23:59")
  })

  it("não aceita data que não existe, incompleta ou sem a hora pedida", () => {
    for (const texto of ["", "31/02/2026", "29/02/2026", "12/28/2026", "28/12", "28/12/0026", "28/12/2026 10:00"]) {
      expect(digitadaParaIso(texto)).toBe("")
    }
    for (const texto of ["28/12/2026", "28/12/2026 24:00", "28/12/2026 10:60"]) {
      expect(digitadaParaIso(texto, true)).toBe("")
    }
    expect(isoParaDigitada("xpto")).toBe("")
  })

  it("o dia gravado volta igual para o campo", () => {
    expect(paraCampoData(parseDataLocal("2026-12-28"))).toBe("2026-12-28")
    expect(paraCampoData(null)).toBe("")
  })
})

describe("mensagens em português", () => {
  it("traduz a recusa do navegador", () => {
    const texto = { validity: { valueMissing: true }, type: "text" }
    expect(mensagemDoCampo(texto)).toBe("Preencha este campo.")
    expect(mensagemDoCampo({ ...texto, type: "select-one" })).toBe("Escolha uma opção.")
    expect(
      mensagemDoCampo({ validity: { rangeUnderflow: true }, type: "number", min: "1" })
    ).toBe("O mínimo é 1.")
  })

  it("regra do servidor sem mensagem própria não responde em inglês", () => {
    const lido = z.number().safeParse("x")
    expect(lido.error?.issues[0].message).toMatch(/^Entrada inválida: esperava/)
  })
})

describe("primeiros passos", () => {
  it("marca o que já existe, na ordem, e some quando está tudo feito", async () => {
    const feitos = async () => (await primeirosPassos("ADMIN")).map((p) => p.feito)
    expect(await feitos()).toEqual([false, false, false, false, false])

    await criarCongregacao()
    expect(await feitos()).toEqual([true, true, false, false, false])

    const { id } = await criarUsuario({ papel: "ADMIN" })
    const { variacoes } = await criarProduto({
      usuarioId: id,
      variacoes: [{ cor: "Preta", tamanho: "M", quantidade: 1 }],
    })
    expect(await feitos()).toEqual([true, true, true, true, false])

    await criarEvento([variacoes[0].id])
    expect(await primeirosPassos("ADMIN")).toEqual([])

    await db.modelo.updateMany({ data: { ativo: false } })
    expect(await feitos()).toEqual([true, true, false, true, true])
  })

  it("operador não recebe passo de tela que não é dele", async () => {
    expect(await primeirosPassos("OPERADOR")).toEqual([])
  })
})
