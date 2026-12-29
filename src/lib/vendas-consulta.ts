import type { PapelUsuario, Prisma } from "@prisma/client"
import { formatarCpf, limparCpf, mascararCpf } from "@/lib/cpf"
import { formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { descreverItem } from "@/lib/estoque-preso"
import { pode } from "@/lib/permissoes"

export const VENDAS_POR_PAGINA = 50

export type VendaLinha = {
  id: string
  data: string
  clienteNome: string
  cpf: string | null // já formatado ou mascarado
  congregacao: string | null
  setor: string | null
  lider: string | null
  evento: string | null
  formaPagamento: string
  pagamentos: { forma: string; valor: number }[]
  total: number
  /** Só vai para quem pode ver lucro. */
  lucroTotal?: number | null
  /** Quem registrou. Só vai para o ADMIN. */
  responsavel?: string | null
  observacoes: string | null
  itens: {
    descricao: string
    quantidade: number
    precoUnitario: number
    subtotal: number
  }[]
}

export type FiltrosDeVenda = Partial<
  Record<
    "de" | "ate" | "forma" | "evento" | "setor" | "q" | "pagina",
    string | string[]
  >
>

/** Dia de Brasília (sem horário de verão), onde quer que o servidor rode. */
function limiteDoDia(dia: unknown, hora: string): Date | undefined {
  if (typeof dia !== "string" || !dia) return undefined
  const data = new Date(`${dia}T${hora}-03:00`)
  return Number.isNaN(data.getTime()) ? undefined : data
}

const texto = (v: string | string[] | undefined) =>
  typeof v === "string" ? v.trim() : ""

/**
 * Uma página do histórico e os totais do filtro INTEIRO, somados pelo banco.
 * O que o papel não pode ver (lucro, responsável, CPF inteiro) não sai daqui.
 */
export async function consultarVendas(
  papel: PapelUsuario,
  filtros: FiltrosDeVenda
) {
  const veCpf = pode(papel, "cpf.verCompleto")
  const veLucro = pode(papel, "lucro.ver")
  // Saber quem é quem na equipe é de quem administra os usuários.
  const veResponsavel = pode(papel, "usuarios.gerenciar")

  const busca = texto(filtros.q)
  const forma = texto(filtros.forma)
  const eventoId = texto(filtros.evento)
  const setorId = texto(filtros.setor)

  // Quem não vê o CPF inteiro só acha pelo número completo: a busca parcial
  // permitiria descobri-lo dígito a dígito.
  const digitos = limparCpf(busca)
  const filtroCpf = veCpf
    ? digitos && { contains: digitos }
    : digitos.length === 11 && { equals: digitos }

  const where: Prisma.VendaWhereInput = {
    data: {
      gte: limiteDoDia(filtros.de, "00:00:00"),
      lte: limiteDoDia(filtros.ate, "23:59:59.999"),
    },
    ...((forma === "CARTAO" || forma === "PIX" || forma === "DINHEIRO") && {
      formaPagamento: forma,
    }),
    ...(eventoId && { eventoId }),
    // O setor do comprador é o da congregação dele.
    ...(setorId && { congregacao: { setorId } }),
    ...(busca && {
      OR: [
        { clienteNome: { contains: busca, mode: "insensitive" } },
        ...(filtroCpf ? [{ cliente: { cpf: filtroCpf } }] : []),
      ],
    }),
  }

  const { _count: quantidade, _sum } = await db.venda.aggregate({
    where,
    _count: true,
    _sum: { total: true },
  })
  const paginas = Math.max(1, Math.ceil(quantidade / VENDAS_POR_PAGINA))
  const pedida = Math.trunc(Number(texto(filtros.pagina))) || 1
  const pagina = Math.min(Math.max(1, pedida), paginas)

  const vendas = await db.venda.findMany({
    where,
    include: {
      cliente: { select: { cpf: true } },
      congregacao: { include: { setor: true } },
      evento: { select: { nome: true } },
      usuario: { select: { nome: true } },
      pagamentos: { orderBy: { valor: "desc" } },
      itens: { include: { variacao: { include: { produto: true } } } },
    },
    orderBy: [{ data: "desc" }, { id: "desc" }],
    skip: (pagina - 1) * VENDAS_POR_PAGINA,
    take: VENDAS_POR_PAGINA,
  })

  const linhas = vendas.map(
    (v): VendaLinha => ({
      id: v.id,
      data: formatarDataHora(v.data),
      clienteNome: v.clienteNome,
      cpf: v.cliente?.cpf
        ? (veCpf ? formatarCpf : mascararCpf)(v.cliente.cpf)
        : null,
      congregacao: v.congregacao?.nome ?? null,
      setor: v.congregacao?.setor.nome ?? null,
      lider: v.liderNome,
      evento: v.evento?.nome ?? null,
      formaPagamento: v.formaPagamento,
      pagamentos: v.pagamentos.map(({ forma, valor }) => ({ forma, valor })),
      total: v.total,
      ...(veLucro && { lucroTotal: v.lucroTotal }),
      ...(veResponsavel && { responsavel: v.usuario?.nome ?? null }),
      observacoes: v.observacoes,
      itens: v.itens.map((i) => ({
        descricao: descreverItem(i.variacao),
        quantidade: i.quantidade,
        precoUnitario: i.precoUnitario,
        subtotal: i.precoUnitario * i.quantidade,
      })),
    })
  )

  return {
    linhas,
    quantidade,
    total: _sum.total ?? 0,
    pagina,
    paginas,
    veLucro,
    veResponsavel,
  }
}
