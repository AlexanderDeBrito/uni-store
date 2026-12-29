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
import { O_QUE_E } from "@/lib/constantes"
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
  dataInicioInicial,
  dataFimInicial,
  statusInicial,
  reserva,
  pedido,
  trigger,
}: {
  eventoId: string
  eventoNome: string
  slug: string
  dataInicioInicial: string
  dataFimInicial: string
  statusInicial: string
  /** Link de reserva; data no formato do campo, em horário de Brasília. */
  reserva: {
    publicada: boolean
    prazo: string
    maxPecas: number | null
    expiraHoras: number | null
  }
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
            <Link2 className="size-5" /> Configurar links
          </DialogTitle>
          <DialogDescription>
            {eventoNome}: quando acontece, e a publicação e os limites de cada
            link. As peças ficam na aba “Peças” da edição.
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
              A reserva só abre com o evento Ativo. Encerrado fecha os dois links,
              mesmo dentro do prazo.
            </p>
          </div>

          <fieldset className="space-y-4 rounded-xl border border-linha p-3">
            <legend className="px-1 text-sm font-semibold text-texto-forte">
              Reserva de evento
            </legend>
            <p className="text-xs text-texto-fraco">{O_QUE_E.reserva}</p>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-muted p-3">
              <input
                type="checkbox"
                name="reservaPublicada"
                defaultChecked={reserva.publicada}
                className="mt-0.5 size-4 accent-primary"
              />
              <span className="text-sm">
                <span className="font-medium text-texto-forte">
                  Publicar o link de reserva
                </span>
                <span className="block text-xs text-texto-fraco">
                  Desmarcado, ninguém consegue reservar, mesmo com o endereço.
                </span>
              </span>
            </label>
            <div className="space-y-2">
              <Label htmlFor="link-prazo">Aceita reservas até</Label>
              <Input
                id="link-prazo"
                name="prazoReserva"
                type="datetime-local"
                defaultValue={reserva.prazo}
              />
              <p className="text-xs text-texto-fraco">
                Horário de Brasília. Em branco, aceita até o fim do evento.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="link-reserva-max">Máximo de peças por telefone</Label>
                <Input
                  id="link-reserva-max"
                  name="reservaMaxPecas"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="Sem limite"
                  defaultValue={reserva.maxPecas ?? ""}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="link-reserva-horas">Horas para retirar</Label>
                <Input
                  id="link-reserva-horas"
                  name="reservaExpiraHoras"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="Até o fim do evento"
                  defaultValue={reserva.expiraHoras ?? ""}
                />
              </div>
            </div>
            <p className="text-xs text-texto-fraco">
              Sem retirada no prazo, a reserva expira e as peças voltam ao estoque
              livre. Mudar as horas vale só para as próximas reservas.
            </p>
          </fieldset>

          <fieldset className="space-y-4 rounded-xl border border-linha p-3">
            <legend className="px-1 text-sm font-semibold text-texto-forte">
              Pedido do líder
            </legend>
            <p className="text-xs text-texto-fraco">
              Nesta página o líder se identifica com o Google e pede pela
              congregação inteira. {O_QUE_E.pedido}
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
