import type { PapelUsuario } from "@prisma/client"
import { pedidoAtrasado } from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { podePassar, precoDoItem } from "@/lib/pedidos"
import { pode } from "@/lib/permissoes"

/** Pedidos com itens e contagens. Preço só sai daqui para quem pode ver custo. */
export async function consultarPedidos(papel: PapelUsuario) {
  const veCusto = pode(papel, "lucro.ver")
  const pedidos = await db.pedidoProducao.findMany({
    include: {
      itens: {
        include: { modelo: { select: { nome: true } } },
        orderBy: { id: "asc" },
      },
      evento: { select: { nome: true } },
      criadoPor: { select: { nome: true } },
      encerradoPor: { select: { nome: true } },
      recebimentos: {
        include: { usuario: { select: { nome: true } }, itens: true },
        orderBy: { criadoEm: "desc" },
      },
    },
    orderBy: [{ dataPedido: "desc" }, { criadoEm: "desc" }],
  })

  return pedidos.map((p) => {
    const itens = p.itens.map((i) => ({
      id: i.id,
      descricao: [[i.modelo.nome, i.cor].filter(Boolean).join(" "), i.tamanho]
        .filter(Boolean)
        .join(" — "),
      pedida: i.quantidadePedida,
      recebida: i.quantidadeRecebida,
      ...(veCusto && { preco: precoDoItem(i, p) }),
    }))
    const descricoes = new Map(itens.map((i) => [i.id, i.descricao]))

    const recebimentos = p.recebimentos.map((r) => ({
      id: r.id,
      data: formatarDataHora(r.criadoEm),
      responsavel: r.usuario.nome,
      observacao: r.observacao,
      itens: r.itens.map((ri) => ({
        id: ri.id,
        descricao: descricoes.get(ri.pedidoItemId) ?? "",
        boa: ri.quantidadeBoa,
        avariada: ri.quantidadeAvariada,
        motivoAvaria: ri.motivoAvaria,
        sobra: ri.quantidadeSobra,
      })),
    }))

    const somar = (valores: number[]) => valores.reduce((a, b) => a + b, 0)
    const contagens = recebimentos.flatMap((r) => r.itens)
    const recebidas = somar(itens.map((i) => i.recebida))
    return {
      id: p.id,
      identificacao: p.identificacao,
      status: p.status,
      atrasado: pedidoAtrasado(p),
      fornecedor: p.fornecedor,
      evento: p.evento?.nome ?? null,
      observacoes: p.observacoes,
      arteUrl: p.arteUrl,
      dataPedido: p.dataPedido.toLocaleDateString("pt-BR"),
      dataPrevisao: p.dataPrevisaoEntrega.toLocaleDateString("pt-BR"),
      ultimoRecebimento:
        p.dataRecebimento && formatarDataHora(p.dataRecebimento),
      criadoPor: p.criadoPor?.nome ?? null,
      encerradoEm: p.encerradoEm && formatarDataHora(p.encerradoEm),
      encerradoPor: p.encerradoPor?.nome ?? null,
      motivoEncerramento: p.motivoEncerramento,
      itens,
      recebimentos,
      pedidas: somar(itens.map((i) => i.pedida)),
      recebidas,
      faltam: somar(itens.map((i) => Math.max(0, i.pedida - i.recebida))),
      avariadas: somar(contagens.map((c) => c.avariada)),
      /** Peças recebidas antes de existir a contagem por recebimento. */
      semContagem: recebidas - somar(contagens.map((c) => c.boa)),
      podeReceber: podePassar(p.status, "RECEBIDO"),
      podeIniciar: podePassar(p.status, "EM_PRODUCAO"),
      podeCancelar: podePassar(p.status, "CANCELADO"),
      podeEncerrar: podePassar(p.status, "ENCERRADO"),
      ...(veCusto && {
        valorTotal: somar(p.itens.map((i) => precoDoItem(i, p) * i.quantidadePedida)),
      }),
    }
  })
}

export type PedidoDaTela = Awaited<ReturnType<typeof consultarPedidos>>[number]
