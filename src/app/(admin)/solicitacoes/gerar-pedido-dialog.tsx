"use client"

import { useActionState, useState } from "react"
import { toast } from "sonner"
import { AlertTriangle, Factory, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatarBRL } from "@/lib/money"
import { estadoInicial } from "@/server/action-state"
import { gerarPedidoDeSolicitacoes } from "@/server/solicitacoes"

export type PreviaItem = { rotulo: string; quantidadePedida: number }

/** "YYYY-MM-DD" no fuso local — `toISOString()` adiantaria o dia no Brasil. */
function hojeLocal() {
  return new Date().toLocaleDateString("sv-SE")
}

export function GerarPedidoDialog({
  eventoId,
  eventoNome,
  itens,
  naoProduziveis,
  totalPecas,
  precoVendaSugerido,
  trigger,
}: {
  eventoId: string
  eventoNome: string
  itens: PreviaItem[]
  naoProduziveis: { rotulo: string; quantidade: number; motivo: string }[]
  totalPecas: number
  precoVendaSugerido: number | null
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)

  // Fechar dentro da própria action evita o setState-em-effect.
  const [state, action, pending] = useActionState(async (
    prev: typeof estadoInicial,
    formData: FormData
  ) => {
    const res = await gerarPedidoDeSolicitacoes(prev, formData)
    if (res.ok) {
      toast.success(res.message)
      setOpen(false)
    }
    return res
  }, estadoInicial)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Factory className="size-5" /> Gerar pedido de produção
          </DialogTitle>
          <DialogDescription>
            {eventoNome} — as solicitações aprovadas viram um pedido só, somadas
            por modelo, cor e tamanho.
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="space-y-5">
          <input type="hidden" name="eventoId" value={eventoId} />

          <div className="overflow-hidden rounded-xl border border-linha">
            <div className="th-label px-4 py-2">
              O que será pedido — {totalPecas} peça(s)
            </div>
            <div className="max-h-48 divide-y divide-linha-suave overflow-y-auto">
              {itens.map((i) => (
                <div
                  key={i.rotulo}
                  className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-texto-medio">
                    {i.rotulo}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-texto-forte">
                    {i.quantidadePedida}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {naoProduziveis.length > 0 && (
            <div className="flex gap-2.5 rounded-xl bg-destructive/5 p-3">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="min-w-0 text-sm">
                <p className="font-medium text-texto-forte">
                  Fora do pedido: peças sem modelo cadastrado
                </p>
                <ul className="mt-1 space-y-0.5 text-texto-medio">
                  {naoProduziveis.map((n) => (
                    <li key={n.rotulo} className="truncate">
                      {n.rotulo} — {n.quantidade} un.
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-texto-fraco">
                  O pedido de produção é por modelo. Cadastre um modelo no
                  produto para incluí-las.
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="gp-id">Identificação do pedido *</Label>
            <Input
              id="gp-id"
              name="identificacao"
              defaultValue={`Lote ${eventoNome}`}
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="gp-forn">Fornecedor</Label>
              <Input id="gp-forn" name="fornecedor" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gp-data">Data do pedido *</Label>
              <Input
                id="gp-data"
                name="dataPedido"
                type="date"
                defaultValue={hojeLocal()}
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="gp-prev">Previsão de recebimento *</Label>
              <Input
                id="gp-prev"
                name="dataPrevisaoEntrega"
                type="date"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gp-preco">Preço por peça *</Label>
              <Input
                id="gp-preco"
                name="precoPorPeca"
                inputMode="decimal"
                placeholder="R$ 0,00"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="gp-venda">Preço de venda sugerido</Label>
            <Input
              id="gp-venda"
              name="precoVendaSugerido"
              inputMode="decimal"
              placeholder="R$ 0,00"
              defaultValue={
                precoVendaSugerido === null ? "" : formatarBRL(precoVendaSugerido)
              }
            />
            <p className="text-xs text-texto-tenue">
              Usado quando o recebimento precisar criar uma peça nova no catálogo.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="gp-obs">Observações</Label>
            <Textarea id="gp-obs" name="observacoes" rows={2} />
          </div>

          {!state.ok && state.message && (
            <p className="text-sm font-medium text-destructive">
              {state.message}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Gerar pedido
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
