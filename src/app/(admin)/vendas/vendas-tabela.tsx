"use client"

import Link from "next/link"
import { useState } from "react"
import { CalendarDays, Pencil, Receipt } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { formatarBRL } from "@/lib/money"
import { labelFormaPagamento } from "@/lib/constantes"
import type { VendaLinha } from "@/lib/vendas-consulta"
import { ExcluirVendaButton } from "./excluir-venda"

/** "Dinheiro + Pix" quando a venda foi dividida. */
function formasUsadas(v: VendaLinha): string {
  const formas = new Set(v.pagamentos.map((p) => p.forma))
  if (formas.size === 0) formas.add(v.formaPagamento)
  if (formas.size > 2) return `Dividido em ${formas.size}`
  return [...formas].map(labelFormaPagamento).join(" + ")
}

function Campo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div>
      <p className="eyebrow mb-0.5">{rotulo}</p>
      <p className="text-sm text-texto-forte">{valor}</p>
    </div>
  )
}

export function VendasTabela({
  vendas,
  veLucro,
  veResponsavel,
  podeEditar,
  podeExcluir,
}: {
  vendas: VendaLinha[]
  veLucro: boolean
  veResponsavel: boolean
  podeEditar: boolean
  podeExcluir: boolean
}) {
  const temAcoes = podeEditar || podeExcluir
  const [selecionada, setSelecionada] = useState<VendaLinha | null>(null)

  return (
    <>
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th-label pl-6">Data</th>
                <th className="th-label">Cliente</th>
                <th className="th-label hidden lg:table-cell">Congregação</th>
                <th className="th-label hidden md:table-cell">Itens</th>
                <th className="th-label">Pagamento</th>
                <th className="th-label text-right">Total</th>
                {veLucro && (
                  <th className="th-label hidden text-right sm:table-cell">
                    Lucro
                  </th>
                )}
                {temAcoes && (
                  <th className="th-label pr-6 text-right">Ações</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-linha-suave">
              {vendas.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-12 text-center text-sm text-texto-tenue"
                  >
                    Nenhuma venda encontrada.
                  </td>
                </tr>
              )}
              {vendas.map((v) => (
                <tr
                  key={v.id}
                  onClick={() => setSelecionada(v)}
                  className="cursor-pointer transition-colors hover:bg-superficie-2/60"
                  title="Clique para ver os detalhes"
                >
                  <td className="px-4 py-4 pl-6 text-sm font-medium whitespace-nowrap text-texto-tenue">
                    {v.data}
                    {veResponsavel && v.responsavel && (
                      <p
                        className="max-w-36 truncate text-xs font-normal text-texto-fraco"
                        title={`Registrada por ${v.responsavel}`}
                      >
                        por {v.responsavel}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-texto-medio">
                        {v.clienteNome.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-medium text-texto-forte"
                          title={v.clienteNome}
                        >
                          {v.clienteNome}
                        </p>
                        {v.cpf && (
                          <p className="text-xs text-texto-tenue">
                            {v.cpf}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-4 py-4 text-sm text-texto-fraco lg:table-cell">
                    {v.congregacao ?? "—"}
                  </td>
                  <td
                    className="hidden max-w-52 truncate px-4 py-4 text-sm text-texto-medio md:table-cell"
                    title={v.itens
                      .map((i) => `${i.quantidade}× ${i.descricao}`)
                      .join(", ")}
                  >
                    {v.itens
                      .map((i) => `${i.quantidade}× ${i.descricao}`)
                      .join(", ")}
                  </td>
                  <td className="px-4 py-4">
                    <span className="rounded-full border border-linha bg-superficie-2 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-texto-medio">
                      {formasUsadas(v)}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-right text-sm font-bold text-texto-forte">
                    {formatarBRL(v.total)}
                  </td>
                  {veLucro && (
                    <td className="hidden px-4 py-4 text-right text-sm sm:table-cell">
                      {v.lucroTotal == null ? (
                        <span className="text-neutral-300" title="Sem custo registrado">
                          n/c
                        </span>
                      ) : (
                        <span className="font-medium text-texto-medio">
                          {formatarBRL(v.lucroTotal)}
                        </span>
                      )}
                    </td>
                  )}
                  {temAcoes && (
                    <td
                      className="px-4 py-4 pr-6 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex justify-end gap-1">
                        {podeEditar && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Editar venda"
                            nativeButton={false}
                            render={<Link href={`/vendas/${v.id}/editar`} />}
                          >
                            <Pencil className="size-4" />
                          </Button>
                        )}
                        {podeExcluir && <ExcluirVendaButton vendaId={v.id} />}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog
        open={selecionada !== null}
        onOpenChange={(aberto) => !aberto && setSelecionada(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {selecionada && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Receipt className="size-5" /> Detalhes da venda
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  <Campo rotulo="Cliente" valor={selecionada.clienteNome} />
                  <Campo
                    rotulo="CPF"
                    valor={selecionada.cpf ?? "não informado"}
                  />
                  <Campo rotulo="Data" valor={selecionada.data} />
                  <Campo
                    rotulo="Pagamento"
                    valor={
                      selecionada.pagamentos.length > 1
                        ? selecionada.pagamentos
                            .map(
                              (p) =>
                                `${labelFormaPagamento(p.forma)} ${formatarBRL(p.valor)}`
                            )
                            .join(" + ")
                        : labelFormaPagamento(selecionada.formaPagamento)
                    }
                  />
                  <Campo
                    rotulo="Congregação"
                    valor={selecionada.congregacao ?? "não informada"}
                  />
                  <Campo
                    rotulo="Setor"
                    valor={selecionada.setor ?? "não informado"}
                  />
                  {selecionada.lider && (
                    <Campo rotulo="Líder" valor={selecionada.lider} />
                  )}
                  {veResponsavel && (
                    <Campo
                      rotulo="Registrada por"
                      valor={selecionada.responsavel ?? "não informado"}
                    />
                  )}
                  {selecionada.evento && (
                    <div>
                      <p className="eyebrow mb-0.5">Evento</p>
                      <p className="flex items-center gap-1.5 text-sm text-texto-forte">
                        <CalendarDays className="size-3.5" />
                        {selecionada.evento}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <p className="eyebrow mb-2">Itens</p>
                  <div className="overflow-hidden rounded-xl border border-linha">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-linha-suave">
                        {selecionada.itens.map((item, i) => (
                          <tr key={i}>
                            <td className="px-3 py-2.5 text-texto-forte">
                              {item.descricao}
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap text-texto-fraco">
                              {item.quantidade} × {formatarBRL(item.precoUnitario)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                              {formatarBRL(item.subtotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {selecionada.observacoes && (
                  <Campo rotulo="Observações" valor={selecionada.observacoes} />
                )}

                <div className="flex items-end justify-between rounded-xl bg-neutral-950 p-4 text-white">
                  <div>
                    <p className="text-xs tracking-widest text-texto-tenue uppercase">
                      Total
                    </p>
                    <p className="text-2xl font-bold">
                      {formatarBRL(selecionada.total)}
                    </p>
                  </div>
                  {veLucro && (
                    <div className="text-right">
                      <p className="text-xs tracking-widest text-texto-tenue uppercase">
                        Lucro
                      </p>
                      <p className="text-lg font-semibold">
                        {selecionada.lucroTotal == null
                          ? "não calculado"
                          : formatarBRL(selecionada.lucroTotal)}
                      </p>
                    </div>
                  )}
                </div>

                {podeEditar && (
                  <Button
                    variant="outline"
                    className="w-full"
                    nativeButton={false}
                    render={<Link href={`/vendas/${selecionada.id}/editar`} />}
                  >
                    <Pencil className="size-4" /> Editar venda
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
