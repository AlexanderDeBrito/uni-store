import type { PapelUsuario } from "@prisma/client"
import { pode, type Permissao } from "@/lib/permissoes"

/** Nome do ícone; o componente é escolhido no cliente (não atravessa a fronteira). */
export type IconeNav =
  | "dashboard"
  | "vendas"
  | "produtos"
  | "estoque"
  | "pedidos"
  | "eventos"
  | "solicitacoes"
  | "reservas"
  | "setores"
  | "congregacoes"
  | "configuracoes"

export type ItemNav = { href: string; label: string; icone: IconeNav }
export type GrupoNav = { titulo: string | null; itens: ItemNav[] }

const GRUPOS: {
  titulo: string | null
  itens: (ItemNav & { permissao: Permissao })[]
}[] = [
  {
    titulo: null,
    itens: [
      { href: "/dashboard", label: "Dashboard", icone: "dashboard", permissao: "dashboard.ver" },
      { href: "/vendas", label: "Vendas", icone: "vendas", permissao: "vendas.ver" },
    ],
  },
  {
    titulo: "Catálogo",
    itens: [
      { href: "/produtos", label: "Produtos", icone: "produtos", permissao: "produtos.ver" },
      { href: "/estoque", label: "Estoque", icone: "estoque", permissao: "estoque.ver" },
      { href: "/pedidos", label: "Pedidos de produção", icone: "pedidos", permissao: "producao.ver" },
    ],
  },
  {
    titulo: "Eventos",
    itens: [
      { href: "/eventos", label: "Eventos", icone: "eventos", permissao: "eventos.ver" },
      { href: "/solicitacoes", label: "Solicitações", icone: "solicitacoes", permissao: "solicitacoes.ver" },
      { href: "/reservas", label: "Reservas", icone: "reservas", permissao: "reservas.ver" },
    ],
  },
  {
    titulo: "Organização",
    itens: [
      { href: "/setores", label: "Setores", icone: "setores", permissao: "organizacao.ver" },
      { href: "/congregacoes", label: "Congregações", icone: "congregacoes", permissao: "organizacao.ver" },
    ],
  },
  {
    titulo: "Administração",
    itens: [
      { href: "/configuracoes", label: "Configurações", icone: "configuracoes", permissao: "usuarios.gerenciar" },
    ],
  },
]

/** Menu do papel, já sem o que ele não pode abrir. Roda no servidor. */
export function montarNavegacao(papel: PapelUsuario): GrupoNav[] {
  return GRUPOS.map(({ titulo, itens }) => ({
    titulo,
    itens: itens
      .filter((i) => pode(papel, i.permissao))
      .map(({ href, label, icone }) => ({ href, label, icone })),
  })).filter((g) => g.itens.length > 0)
}

/** Item aceso: o href mais longo que casa, para uma subrota não acender dois. */
export function hrefAtivo(pathname: string, hrefs: string[]): string | null {
  return hrefs
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .reduce<string | null>(
      (maior, h) => (h.length > (maior?.length ?? 0) ? h : maior),
      null
    )
}
