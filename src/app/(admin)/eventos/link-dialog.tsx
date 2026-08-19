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
  trigger,
}: {
  eventoId: string
  eventoNome: string
  slug: string
  prazoInicial: string
  dataInicioInicial: string
  dataFimInicial: string
  statusInicial: string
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
            <Label htmlFor="link-prazo">Link disponível até</Label>
            <Input
              id="link-prazo"
              name="prazoReserva"
              type="datetime-local"
              defaultValue={prazoInicial}
            />
            <p className="text-xs text-texto-tenue">
              Depois desta data e hora o link expira automaticamente. Deixe em
              branco para não expirar.
            </p>
          </div>

          {/* O card do evento mostra só o link de reserva; o do líder mora aqui
              para não ficar sem porta de entrada. */}
          <div className="space-y-2 rounded-xl border border-linha p-3">
            <Label>Link da solicitação do líder</Label>
            <p className="text-xs text-texto-tenue">
              Nesta página o líder pede pela congregação inteira, pessoa a
              pessoa. O link de reserva individual fica no card do evento.
            </p>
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
          </div>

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
