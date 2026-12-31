import type { PapelUsuario } from "@prisma/client"
import { db } from "@/lib/db"
import { pode, type Permissao } from "@/lib/permissoes"

export type Passo = {
  titulo: string
  descricao: string
  href: string
  feito: boolean
}

// Na ordem em que um depende do outro.
const PASSOS: (Omit<Passo, "feito"> & {
  permissao: Permissao
  contar: () => Promise<number>
})[] = [
  {
    titulo: "Cadastrar um setor",
    descricao: "Agrupa as congregações.",
    href: "/setores",
    permissao: "organizacao.gerenciar",
    contar: () => db.setor.count({ where: { ativo: true } }),
  },
  {
    titulo: "Cadastrar uma congregação",
    descricao: "Aparece na venda, na reserva e no pedido do líder.",
    href: "/congregacoes",
    permissao: "organizacao.gerenciar",
    contar: () => db.congregacao.count({ where: { ativo: true } }),
  },
  {
    titulo: "Cadastrar um modelo",
    descricao: "A arte que os produtos e os pedidos de produção usam.",
    href: "/produtos/modelos",
    permissao: "produtos.gerenciar",
    contar: () => db.modelo.count({ where: { ativo: true } }),
  },
  {
    titulo: "Cadastrar um produto",
    descricao: "Com preço, cores, tamanhos e estoque inicial.",
    href: "/produtos",
    permissao: "produtos.gerenciar",
    contar: () => db.produto.count({ where: { ativo: true } }),
  },
  {
    titulo: "Criar um evento",
    descricao: "Abre os links de reserva e de pedido do líder.",
    href: "/eventos",
    permissao: "eventos.gerenciar",
    contar: () => db.evento.count(),
  },
]

/**
 * O que falta para a loja começar, só com os passos que este papel pode dar.
 * Vazio quando não há passo para ele ou quando está tudo feito.
 */
export async function primeirosPassos(papel: PapelUsuario): Promise<Passo[]> {
  const passos = await Promise.all(
    PASSOS.filter((p) => pode(papel, p.permissao)).map(
      async ({ titulo, descricao, href, contar }) => ({
        titulo,
        descricao,
        href,
        feito: (await contar()) > 0,
      })
    )
  )
  return passos.every((p) => p.feito) ? [] : passos
}
