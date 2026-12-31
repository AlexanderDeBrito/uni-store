import type { PedidoVisto } from "@/lib/acompanhamento"
import { formatarBRL } from "@/lib/money"
import { cn } from "@/lib/utils"

/** Peças e total: na revisão antes de enviar e no pedido já gravado. */
export function TabelaDePecas({
  linhas,
  totalPecas,
  total,
  rotuloDoTotal = "Total estimado",
}: Pick<PedidoVisto, "linhas" | "totalPecas" | "total"> & {
  rotuloDoTotal?: string
}) {
  return (
    <div>
      <ul className="divide-y divide-neutral-200 text-sm">
        {linhas.map((l) => (
          <li key={l.descricao} className="flex items-start justify-between gap-3 py-2">
            <span className="min-w-0 break-words text-neutral-700">{l.descricao}</span>
            <span className="shrink-0 text-right tabular-nums">
              <strong className="text-neutral-900">{l.quantidade} un.</strong>
              {l.entregue !== null && l.entregue !== l.quantidade && (
                <span className="block text-neutral-600">entregues: {l.entregue}</span>
              )}
              {l.entregue === null && l.subtotal !== null && (
                <span className="block text-neutral-600">{formatarBRL(l.subtotal)}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-neutral-950 px-4 py-3 text-white">
        <span className="text-sm">
          {totalPecas} {totalPecas === 1 ? "peça" : "peças"}
        </span>
        {total !== null && (
          <span className="text-sm">
            {rotuloDoTotal}{" "}
            <strong className="ml-1 text-lg tabular-nums">{formatarBRL(total)}</strong>
          </span>
        )}
      </div>
    </div>
  )
}

export function ResumoDoPedido({ pedido }: { pedido: PedidoVisto }) {
  const cancelado = pedido.status === "CANCELADA"
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-neutral-600">Protocolo</p>
          <p className="font-mono text-2xl font-bold text-neutral-900">{pedido.codigo}</p>
        </div>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-sm font-semibold",
            cancelado ? "bg-neutral-200 text-neutral-800" : "bg-primary text-neutral-950"
          )}
        >
          {pedido.rotulo}
        </span>
      </div>

      {pedido.motivoCancelamento && (
        <p className="rounded-xl bg-neutral-100 px-4 py-3 text-sm text-neutral-800">
          Motivo do cancelamento: {pedido.motivoCancelamento}
        </p>
      )}

      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-neutral-600">Congregação</dt>
          <dd className="font-medium break-words text-neutral-900">{pedido.congregacao}</dd>
        </div>
        {pedido.formaPagamento && (
          <div>
            <dt className="text-neutral-600">Pagamento pretendido</dt>
            <dd className="font-medium text-neutral-900">{pedido.formaPagamento}</dd>
          </div>
        )}
        {pedido.marcos.map((m) => (
          <div key={m.rotulo}>
            <dt className="text-neutral-600">{m.rotulo} em</dt>
            <dd className="font-medium text-neutral-900 tabular-nums">{m.quando}</dd>
          </div>
        ))}
      </dl>

      <TabelaDePecas
        linhas={pedido.linhas}
        totalPecas={pedido.totalPecas}
        total={pedido.total}
        rotuloDoTotal={pedido.pago ? "Total pago" : "Total estimado"}
      />
    </div>
  )
}
