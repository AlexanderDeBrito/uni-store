import { describe, expect, it } from "vitest"
import { hrefAtivo, montarNavegacao } from "@/lib/navegacao"
import { PERMISSOES, pode, type Permissao } from "@/lib/permissoes"

/** Escrita à mão, sem reaproveitar a lista do código: é a regra combinada. */
const OPERADOR_PODE: Record<Permissao, boolean> = {
  "dashboard.ver": true,
  "vendas.ver": true,
  "vendas.criar": true,
  "produtos.ver": true,
  "estoque.ver": true,
  "eventos.ver": true,
  "reservas.ver": true,
  "reservas.operar": true,
  "solicitacoes.ver": true,
  "solicitacoes.entregar": true,
  "lucro.ver": false,
  "cpf.verCompleto": false,
  "vendas.editar": false,
  "vendas.excluir": false,
  "produtos.gerenciar": false,
  "estoque.movimentar": false,
  "producao.ver": false,
  "producao.gerenciar": false,
  "eventos.gerenciar": false,
  "reservas.gerenciar": false,
  "solicitacoes.gerenciar": false,
  "organizacao.ver": false,
  "organizacao.gerenciar": false,
  "usuarios.gerenciar": false,
}

it("pode(): ADMIN tudo, OPERADOR só o combinado", () => {
  for (const permissao of PERMISSOES) {
    expect(pode("ADMIN", permissao), permissao).toBe(true)
    expect(pode("OPERADOR", permissao), permissao).toBe(OPERADOR_PODE[permissao])
  }
})

describe("menu", () => {
  const hrefs = (papel: "ADMIN" | "OPERADOR") =>
    montarNavegacao(papel).flatMap((g) => g.itens.map((i) => i.href))

  it("mostra só o que o papel pode abrir, sem grupo vazio", () => {
    expect(hrefs("OPERADOR")).toEqual([
      "/dashboard",
      "/vendas",
      "/produtos",
      "/estoque",
      "/eventos",
      "/solicitacoes",
      "/reservas",
    ])
    expect(hrefs("ADMIN")).toEqual(
      expect.arrayContaining(["/pedidos", "/setores", "/congregacoes"])
    )
    const titulos = montarNavegacao("OPERADOR").map((g) => g.titulo)
    expect(titulos).not.toContain("Organização")
    expect(titulos).not.toContain("Administração")
    expect(montarNavegacao("ADMIN").at(-1)).toMatchObject({
      titulo: "Administração",
      itens: [{ href: "/configuracoes" }],
    })
    expect(hrefAtivo("/configuracoes/usuarios", hrefs("ADMIN"))).toBe(
      "/configuracoes"
    )
  })

  it("acende só o href mais longo que casa", () => {
    const itens = ["/estoque", "/estoque/movimentacoes", "/pedidos"]
    expect(hrefAtivo("/estoque/movimentacoes", itens)).toBe(
      "/estoque/movimentacoes"
    )
    expect(hrefAtivo("/estoque", itens)).toBe("/estoque")
    expect(hrefAtivo("/estoque/outra", itens)).toBe("/estoque")
    expect(hrefAtivo("/pedidos-antigos", itens)).toBeNull()
  })
})
