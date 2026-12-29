"use client"

import { useActionState, useState } from "react"
import { toast } from "sonner"
import { Link2, Loader2 } from "lucide-react"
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
import { NativeSelect } from "@/components/ui/native-select"
import { estadoInicial } from "@/server/action-state"
import { CopiarLink } from "./copiar-link"
import { configurarLinkReserva } from "@/server/eventos"

/** Usado também pela aba "Peças" da edição do evento. */
export type ProdutoLink = {
  id: string
  label: string
  precoVenda: number
  disponivel: number
}

export function LinkDialog({
  eventoId,
  eventoNome,
  slug,
  prazoInicial,
  dataInicioInicial,
  dataFimInicial,
  statusInicial,
  pedido,
  trigger,
}: {
  eventoId: string
  eventoNome: string
  slug: string
  prazoInicial: string
  dataInicioInicial: string
  dataFimInicial: string
  statusInicial: string
  /** Link do líder; datas no formato do campo, em horário de Brasília. */
  pedido: {
    publicado: boolean
    abreEm: string
    fechaEm: string
    maxPecas: number | null
  }
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)

  // Fechar dentro da própria action evita o setState-em-effect.
  const [state, action, pending] = useActionState(async (
    prev: typeof estadoInicial,
    formData: FormData
  ) => {
    const res = await configurarLinkReserva(prev, formData)
    if (res.ok) {
      toast.success(res.message)
      setOpen(false)
    }
    return res
  }, estadoInicial)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Link2 className="size-5" /> Configurar link
          </DialogTitle>
          <DialogDescription>
            {eventoNome} — quando o evento acontece, se está aberto e até quando
            o link aceita pedidos. As peças ficam na aba “Peças” da edição.
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="space-y-5">
          <input type="hidden" name="eventoId" value={eventoId} />

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="link-inicio">Data de início *</Label>
              <Input
                id="link-inicio"
                name="dataInicio"
                type="date"
                defaultValue={dataInicioInicial}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="link-fim">Data de término</Label>
              <Input
                id="link-fim"
                name="dataFim"
                type="date"
                defaultValue={dataFimInicial}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="link-status">Status *</Label>
            <NativeSelect
              id="link-status"
              name="status"
              defaultValue={statusInicial}
              required
            >
              <option value="PLANEJADO">Planejado</option>
              <option value="ATIVO">Ativo</option>
              <option value="ENCERRADO">Encerrado</option>
            </NativeSelect>
            <p className="text-xs text-texto-tenue">
              Encerrado fecha o link público, mesmo dentro do prazo.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="link-prazo">Link de reserva disponível até</Label>
            <Input
              id="link-prazo"
              name="prazoReserva"
              type="datetime-local"
              defaultValue={prazoInicial}
            />
            <p className="text-xs text-texto-tenue">
              Vale para a reserva individual. Depois desta data e hora ela expira
              automaticamente. Deixe em branco para não expirar.
            </p>
          </div>

          <fieldset className="space-y-4 rounded-xl border border-linha p-3">
            <legend className="px-1 text-sm font-semibold text-texto-forte">
              Pedido do líder
            </legend>
            <p className="text-xs text-texto-fraco">
              Nesta página o líder se identifica com o Google e pede pela
              congregação inteira. O pedido não prende estoque. O link de reserva
              individual fica no card do evento.
            </p>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-muted p-3">
              <input
                type="checkbox"
                name="pedidoPublicado"
                defaultChecked={pedido.publicado}
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="text-sm">
                <span className="font-medium text-texto-forte">
                  Publicar o link do líder
                </span>
                <span className="block text-xs text-texto-fraco">
                  Desmarcado, ninguém consegue pedir, mesmo com o endereço.
                </span>
              </span>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="link-pedido-abre">Abre em</Label>
                <Input
                  id="link-pedido-abre"
                  name="pedidoAbreEm"
                  type="datetime-local"
                  defaultValue={pedido.abreEm}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="link-pedido-fecha">Fecha em</Label>
                <Input
                  id="link-pedido-fecha"
                  name="pedidoFechaEm"
                  type="datetime-local"
                  defaultValue={pedido.fechaEm}
                />
              </div>
            </div>
            <p className="text-xs text-texto-fraco">
              Horário de Brasília. Em branco: abre ao publicar e não tem prazo.
              Depois de fechar, o líder não altera mais o pedido.
            </p>
            <div className="space-y-2">
              <Label htmlFor="link-pedido-max">Máximo de peças por pedido</Label>
              <Input
                id="link-pedido-max"
                name="pedidoMaxPecas"
                type="number"
                inputMode="numeric"
                min={1}
                placeholder="Sem limite"
                defaultValue={pedido.maxPecas ?? ""}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <CopiarLink
                slug={slug}
                base="solicitacao"
                rotulo="Copiar link do líder"
              />
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                nativeButton={false}
                render={
                  <a
                    href={`/solicitacao/${slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                Abrir
              </Button>
            </div>
          </fieldset>

          {!state.ok && state.message && (
            <p className="text-sm font-medium text-destructive">
              {state.message}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
