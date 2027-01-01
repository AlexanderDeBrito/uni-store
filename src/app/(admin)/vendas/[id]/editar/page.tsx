import { notFound } from "next/navigation"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { PageHeader } from "@/components/layout/page-header"
import { VendaForm } from "../../venda-form"

export const metadata = { title: "Editar venda — UNI STORE" }

export default async function EditarVendaPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await exigir("vendas.editar")
  const { id } = await params
  await liberarReservasVencidas()

  const venda = await db.venda.findUnique({
    where: { id },
    include: {
      cliente: true,
      congregacao: true,
      itens: true,
      pagamentos: true,
    },
  })
  if (!venda) notFound()

  const [setores, congregacoes, produtos, eventos] = await Promise.all([
    db.setor.findMany({ orderBy: { nome: "asc" } }),
    db.congregacao.findMany({ orderBy: { nome: "asc" } }),
    db.produto.findMany({
      // Fora de venda, só os que já estão nesta venda.
      where: {
        OR: [
          { ativo: true },
          { variacoes: { some: { vendaItens: { some: { vendaId: id } } } } },
        ],
      },
      include: { variacoes: { orderBy: [{ cor: "asc" }, { tamanho: "asc" }] } },
      orderBy: { nome: "asc" },
    }),
    db.evento.findMany({
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
  ])

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Movimento"
        titulo="Editar venda"
        subtitulo="O estoque é ajustado automaticamente ao salvar"
      />
      <VendaForm
        setores={setores.map((s) => ({ id: s.id, nome: s.nome }))}
        congregacoes={congregacoes.map((c) => ({
          id: c.id,
          nome: c.nome,
          setorId: c.setorId,
          lider: c.lider,
        }))}
        produtos={produtos.map((p) => ({
          id: p.id,
          nome: p.nome,
          precoVenda: p.precoVenda,
          precoDinheiro: p.precoDinheiro,
          variacoes: p.variacoes.map((v) => ({
            id: v.id,
            cor: v.cor,
            tamanho: v.tamanho,
            // Esta venda já baixou o estoque: soma de volta o que ela consumiu
            // para a edição não acusar falta indevida.
            disponivel:
              v.estoqueAtual -
              v.estoqueReservado +
              venda.itens
                .filter((i) => i.variacaoId === v.id)
                .reduce((acc, i) => acc + i.quantidade, 0),
          })),
        }))}
        eventos={eventos}
        vendaInicial={{
          id: venda.id,
          cpf: venda.cliente?.cpf ?? "",
          nome: venda.clienteNome,
          setorId: venda.congregacao?.setorId ?? "",
          congregacaoId: venda.congregacaoId ?? "",
          liderNome: venda.liderNome ?? "",
          eventoId: venda.eventoId ?? "",
          formaPagamento: venda.formaPagamento,
          pagamentos: venda.pagamentos.map((p) => ({
            forma: p.forma,
            valor: p.valor,
          })),
          observacoes: venda.observacoes ?? "",
          itens: venda.itens.map((i) => ({
            id: i.id,
            variacaoId: i.variacaoId,
            quantidade: i.quantidade,
            precoUnitario: i.precoUnitario,
          })),
        }}
      />
    </div>
  )
}
