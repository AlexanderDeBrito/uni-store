import { Package, Plus } from "lucide-react"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { pode } from "@/lib/permissoes"
import { storageConfigurado } from "@/lib/storage"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { ProdutosTabs } from "./tabs"
import { ProdutoDialog } from "./produto-dialog"
import { FiltrosCatalogo } from "./filtros-catalogo"
import { CardProduto } from "./card-produto"

export const metadata = { title: "Produtos — UNI STORE" }

export default async function ProdutosPage({
  searchParams,
}: {
  searchParams: Promise<{ categoria?: string; q?: string }>
}) {
  const { papel } = await exigir("produtos.ver")
  const podeGerenciar = pode(papel, "produtos.gerenciar")
  const veCusto = pode(papel, "lucro.ver")
  const { categoria, q } = await searchParams
  const busca = q?.trim()
  await liberarReservasVencidas()

  const categoriaValida =
    categoria === "VESTUARIO" ||
    categoria === "ACESSORIO" ||
    categoria === "INSTITUCIONAL" ||
    categoria === "ALIMENTO"
      ? categoria
      : undefined

  const [produtos, modelos] = await Promise.all([
    db.produto.findMany({
      where: {
        categoria: categoriaValida,
        ...(busca && {
          nome: { contains: busca, mode: "insensitive" as const },
        }),
      },
      include: {
        modelo: true,
        variacoes: { orderBy: [{ cor: "asc" }, { tamanho: "asc" }] },
      },
      orderBy: [{ categoria: "asc" }, { nome: "asc" }],
    }),
    db.modelo.findMany({ where: { ativo: true }, orderBy: { nome: "asc" } }),
  ])

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Catálogo"
        titulo="Produtos"
        subtitulo="Vitrine por produto — cada card reúne as variações e o estoque"
        acao={
          podeGerenciar && (
            <ProdutoDialog
              modelos={modelos}
              uploadDisponivel={storageConfigurado()}
              trigger={
                <Button className="rounded-xl">
                  <Plus className="size-4" /> Novo produto
                </Button>
              }
            />
          )
        }
      />

      {podeGerenciar && <ProdutosTabs />}

      <FiltrosCatalogo resultados={produtos.length} />

      {produtos.length === 0 ? (
        busca || categoriaValida ? (
          <NadaNoFiltro icone={Package} titulo="Nenhum produto neste filtro" />
        ) : (
          <EstadoVazio
            icone={Package}
            titulo="Nenhum produto cadastrado"
            texto={
              !podeGerenciar
                ? "Um administrador precisa cadastrar os produtos."
                : modelos.length === 0
                  ? "Todo produto usa um modelo: cadastre o modelo primeiro."
                  : "Cadastre o primeiro, com cores, tamanhos e estoque inicial."
            }
            acao={
              podeGerenciar &&
              (modelos.length === 0 ? (
                <IrPara href="/produtos/modelos">Cadastrar modelo</IrPara>
              ) : (
                <ProdutoDialog
                  modelos={modelos}
                  uploadDisponivel={storageConfigurado()}
                  trigger={
                    <Button variant="outline" className="rounded-xl">
                      Cadastrar produto
                    </Button>
                  }
                />
              ))
            }
          />
        )
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {produtos.map((p) => (
            <CardProduto
              key={p.id}
              produto={{
                id: p.id,
                nome: p.nome,
                categoria: p.categoria,
                descricao: p.descricao,
                precoVenda: p.precoVenda,
                precoDinheiro: p.precoDinheiro,
                custoReferencia: veCusto ? p.custoReferencia : null,
                imagemUrl: p.imagemUrl,
                imagemTipo: p.imagemTipo,
                imagemNome: p.imagemNome,
                ativo: p.ativo,
                unidadeMedida: p.unidadeMedida,
                mlPorPorcao: p.mlPorPorcao,
                modeloId: p.modeloId,
                modelo: p.modelo
                  ? {
                      nome: p.modelo.nome,
                      arquivoUrl: p.modelo.arquivoUrl,
                      arquivoTipo: p.modelo.arquivoTipo,
                    }
                  : null,
                variacoes: p.variacoes.map((v) => ({
                  id: v.id,
                  cor: v.cor,
                  tamanho: v.tamanho,
                  estoqueAtual: v.estoqueAtual,
                  estoqueReservado: v.estoqueReservado,
                })),
              }}
              modelos={modelos}
              uploadDisponivel={storageConfigurado()}
              podeGerenciar={podeGerenciar}
              veCusto={veCusto}
            />
          ))}
        </div>
      )}
    </div>
  )
}
