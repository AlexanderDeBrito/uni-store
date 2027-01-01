import Link from "next/link"
import { Check, Package, Ticket } from "lucide-react"
import type { StatusReserva } from "@prisma/client"
import { db } from "@/lib/db"
import { exigir } from "@/lib/auth"
import { pode } from "@/lib/permissoes"
import { formatarBRL } from "@/lib/money"
import { precoNaForma } from "@/lib/preco"
import {
  O_QUE_E,
  STATUS_RESERVA,
  labelFormaPagamento,
} from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import { descreverVariacao } from "@/lib/produto"
import { validadeDaReserva } from "@/lib/reservas"
import { descreverPagamentos } from "@/lib/solicitacoes-consulta"
import { Button } from "@/components/ui/button"
import {
  EstadoVazio,
  IrPara,
  NadaNoFiltro,
} from "@/components/layout/estado-vazio"
import { PageHeader } from "@/components/layout/page-header"
import { StatCard } from "@/components/layout/stat-card"
import { liberarReservasVencidas } from "@/lib/vencimentos"
import { FiltrosReservas } from "./filtros-reservas"
import { AcoesReserva } from "./acoes-reserva"
import { RetiradaDialog } from "./retirada-dialog"

export const metadata = { title: "Reservas — UNI STORE" }

const ESTILO_STATUS: Record<StatusReserva, string> = {
  RETIRADA: "bg-neutral-900 text-white",
  CANCELADA: "bg-muted text-texto-tenue",
  INADIMPLENTE: "bg-destructive/10 text-destructive",
  EXPIRADA: "bg-destructive/10 text-destructive",
  RESERVADA: "border border-linha bg-superficie-2 text-texto-medio",
}

export default async function ReservasPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; evento?: string; status?: string }>
}) {
  const { papel } = await exigir("reservas.ver")
  const podeOperar = pode(papel, "reservas.operar")
  const podeGerenciar = pode(papel, "reservas.gerenciar")
  const veVenda = pode(papel, "vendas.ver")
  const editaVenda = pode(papel, "vendas.editar")

  // As que passaram da validade são encerradas aqui e devolvem as peças.
  await liberarReservasVencidas()

  const { q, evento, status } = await searchParams
  const busca = q?.trim()

  const [reservas, eventos] = await Promise.all([
    db.reserva.findMany({
      where: {
        eventoId: evento || undefined,
        status:
          status && Object.hasOwn(STATUS_RESERVA, status)
            ? (status as StatusReserva)
            : undefined,
        ...(busca && {
          OR: [
            { nome: { contains: busca, mode: "insensitive" as const } },
            { telefone: { contains: busca } },
            { codigo: { contains: busca.toUpperCase() } },
          ],
        }),
      },
      include: {
        itens: { include: { variacao: { include: { produto: true } } } },
        evento: { select: { nome: true, dataInicio: true, dataFim: true } },
        venda: {
          select: {
            id: true,
            total: true,
            pagamentos: { orderBy: { valor: "desc" } },
          },
        },
        congregacao: { select: { nome: true } },
      },
      orderBy: { dataReserva: "desc" },
      take: 200,
    }),
    db.evento.findMany({
      orderBy: { dataInicio: "desc" },
      select: { id: true, nome: true },
    }),
  ])

  const abertas = reservas.filter((r) => r.status === "RESERVADA")
  const pecasPresas = abertas.reduce(
    (acc, r) => acc + r.itens.reduce((s, i) => s + i.quantidade, 0),
    0
  )
  /** Pelo pagamento que a pessoa pretende; na retirada vale como ela pagar. */
  const valorDe = (r: (typeof reservas)[number]) =>
    r.itens.reduce(
      (acc, i) =>
        acc +
        i.quantidade *
          precoNaForma(
            { precoVenda: i.precoUnitario, precoDinheiro: i.precoDinheiro },
            r.formaPagamento === "DINHEIRO"
          ),
      0
    )
  const valorPrevisto = abertas.reduce((acc, r) => acc + valorDe(r), 0)

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Eventos"
        titulo="Reservas"
        subtitulo={O_QUE_E.reserva}
      />

      <div
        data-tour="resumo"
        className="mb-6 grid grid-cols-1 gap-5 sm:grid-cols-3"
      >
        <StatCard
          icone={Ticket}
          etiqueta="Aguardando retirada"
          valor={String(abertas.length)}
          detalhe={`de ${reservas.length} reserva(s) no filtro`}
        />
        <StatCard
          icone={Package}
          etiqueta="Peças separadas"
          valor={String(pecasPresas)}
          detalhe="presas no estoque"
          destaque
        />
        <StatCard
          icone={Check}
          etiqueta="Valor previsto"
          valor={formatarBRL(valorPrevisto)}
          detalhe="a receber nas retiradas"
        />
      </div>

      <FiltrosReservas eventos={eventos} />

      {reservas.length === 0 ? (
        busca || evento || status ? (
          <NadaNoFiltro icone={Ticket} titulo="Nenhuma reserva neste filtro" />
        ) : (
          <EstadoVazio
            icone={Ticket}
            titulo="Nenhuma reserva ainda"
            texto={
              eventos.length === 0
                ? "As reservas chegam pelo link de um evento, e ainda não há evento."
                : "As reservas chegam pelo link do evento, publicado em Eventos."
            }
            acao={
              pode(papel, "eventos.gerenciar") && (
                <IrPara href="/eventos">
                  {eventos.length === 0 ? "Criar evento" : "Configurar links"}
                </IrPara>
              )
            }
          />
        )
      ) : (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th-label pl-6">Código</th>
                  <th className="th-label">Cliente</th>
                  <th className="th-label hidden md:table-cell">Peças</th>
                  <th className="th-label hidden lg:table-cell">Evento</th>
                  <th className="th-label text-right">Total</th>
                  <th className="th-label">Status</th>
                  <th className="th-label pr-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {reservas.map((r) => {
                  const total = valorDe(r)
                  const pecas = r.itens.reduce((acc, i) => acc + i.quantidade, 0)
                  return (
                    <tr
                      key={r.id}
                      className="transition-colors hover:bg-superficie-2/60"
                    >
                      <td className="px-4 py-4 pl-6">
                        <span className="rounded-lg bg-neutral-900 px-2.5 py-1 font-mono text-xs font-bold whitespace-nowrap text-white">
                          {r.codigo}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-sm font-medium text-texto-forte">
                          {r.nome}
                        </p>
                        <p className="text-xs text-texto-tenue">
                          {r.telefone}
                          {r.congregacao && ` · ${r.congregacao.nome}`}
                        </p>
                      </td>
                      <td className="hidden max-w-64 px-4 py-4 text-sm text-texto-medio md:table-cell">
                        <p
                          className="truncate"
                          title={r.itens
                            .map(
                              (i) =>
                                `${i.quantidade}× ${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`
                            )
                            .join(", ")}
                        >
                          {r.itens
                            .map(
                              (i) =>
                                `${i.quantidade}× ${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`
                            )
                            .join(", ")}
                        </p>
                        <p className="text-xs text-texto-tenue">
                          {pecas} peça{pecas === 1 ? "" : "s"}
                          {r.formaPagamento &&
                            ` · pretende ${labelFormaPagamento(r.formaPagamento)}`}
                        </p>
                      </td>
                      <td className="hidden px-4 py-4 text-sm text-texto-fraco lg:table-cell">
                        {r.evento.nome}
                      </td>
                      <td className="px-4 py-4 text-right text-sm font-bold text-texto-forte">
                        {formatarBRL(total)}
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${ESTILO_STATUS[r.status]}`}
                        >
                          {STATUS_RESERVA[r.status]}
                        </span>
                        <p className="mt-1.5 min-w-40 text-xs text-texto-fraco">
                          {r.status === "RESERVADA" &&
                            `Aguardando retirada e pagamento, válida até ${formatarDataHora(validadeDaReserva(r, r.evento).ate)}`}
                          {r.status === "RETIRADA" &&
                            r.dataRetirada &&
                            `Em ${formatarDataHora(r.dataRetirada)}`}
                          {r.status === "EXPIRADA" &&
                            r.expiraEm &&
                            `Venceu em ${formatarDataHora(r.expiraEm)}. `}
                          {r.encerradaEm &&
                            `Peças devolvidas em ${formatarDataHora(r.encerradaEm)}`}
                        </p>
                      </td>
                      <td className="px-4 py-4 pr-6 text-right">
                        {r.status === "RESERVADA" && podeOperar && (
                          <div className="flex items-center justify-end gap-1">
                            <RetiradaDialog
                              reservaId={r.id}
                              codigo={r.codigo}
                              nome={r.nome}
                              podeAjustar={podeGerenciar}
                              itens={r.itens.map((i) => ({
                                id: i.id,
                                descricao: `${i.variacao.produto.nome} ${descreverVariacao(i.variacao)}`,
                                quantidade: i.quantidade,
                                precoVenda: i.precoUnitario,
                                precoDinheiro: i.precoDinheiro,
                                disponivelExtra:
                                  i.variacao.estoqueAtual -
                                  i.variacao.estoqueReservado,
                              }))}
                              trigger={
                                <Button size="sm" className="rounded-xl">
                                  <Check className="size-4" /> Retirar
                                </Button>
                              }
                            />
                            <AcoesReserva
                              reservaId={r.id}
                              podeCancelar={podeGerenciar}
                            />
                          </div>
                        )}
                        {r.status === "RETIRADA" && veVenda && (
                          <div className="text-xs text-texto-fraco">
                            {r.venda ? (
                              <>
                                <p className="font-medium text-texto-forte">
                                  Venda de {formatarBRL(r.venda.total)}
                                </p>
                                <p>{descreverPagamentos(r.venda.pagamentos)}</p>
                                {editaVenda && (
                                  <Link
                                    href={`/vendas/${r.venda.id}/editar`}
                                    className="underline underline-offset-4"
                                  >
                                    Abrir venda
                                  </Link>
                                )}
                              </>
                            ) : (
                              "Sem venda vinculada"
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
