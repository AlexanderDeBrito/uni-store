import { describe, expect, it } from "vitest"
import { validarCpf } from "@/lib/cpf"
import { exigirBancoDeTeste } from "./helpers/ambiente"
import { gerarCpf } from "./helpers/fabricas"

describe("proteção contra banco que não é de teste", () => {
  const remota = "postgresql://u:s@banco.example.test:5432/unistore_test"

  it("aceita banco local de teste", () => {
    const url = "postgresql://u:s@127.0.0.1:5999/unistore_test"
    expect(exigirBancoDeTeste(url, "")).toBe(url)
  })

  it("recusa host remoto, a não ser que seja a TEST_DATABASE_URL", () => {
    expect(() => exigirBancoDeTeste(remota, "")).toThrow("não é local")
    expect(exigirBancoDeTeste(remota, remota)).toBe(remota)
  })

  it("recusa banco sem 'test' no nome, mesmo local ou explícito", () => {
    const url = "postgresql://u:s@localhost:5432/unistore"
    expect(() => exigirBancoDeTeste(url, url)).toThrow("não tem")
  })

  it("recusa URL ausente ou inválida", () => {
    expect(() => exigirBancoDeTeste(undefined, "")).toThrow("não definida")
    expect(() => exigirBancoDeTeste("xpto", "")).toThrow("não é uma URL")
  })
})

it("gerarCpf produz CPFs que a validação do sistema aceita", () => {
  for (let n = 1; n <= 200; n++) expect(validarCpf(gerarCpf(n))).toBe(true)
})
