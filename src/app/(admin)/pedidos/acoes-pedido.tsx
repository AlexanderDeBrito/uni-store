"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Ban, Factory, Loader2, PackageX } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { ActionState } from "@/server/action-state"
import {
  cancelarPedido,
  encerrarComFalta,
  iniciarProducao,
} from "@/server/pedidos-producao"

/** Roda a action, avisa o resultado e chama `aoDarCerto`. */
function useAcao(aoDarCerto?: () => void) {
  const [pending, startTransition] = useTransition()
  function executar(acao: () => Promise<ActionState>) {
    startTransition(async () => {
      try {
        const res = await acao()
        if (res.ok) {
          toast.success(res.message)
          aoDarCerto?.()
        } else {
          toast.error(res.message)
        }
      } catch {
        toast.error("Sem resposta do sistema. Atualize a página e confira.")
      }
    })
  }
  return [pending, executar] as const
}

export function IniciarProducaoButton({ pedidoId }: { pedidoId: string }) {
  const [pending, executar] = useAcao()
  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-xl"
      disabled={pending}
      onClick={() => executar(() => iniciarProducao(pedidoId))}
    >
      {pending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Factory className="size-4" />
      )}
      Em produção
    </Button>
  )
}

export function CancelarPedidoButton({
  pedidoId,
  identificacao,
}: {
  pedidoId: string
  identificacao: string
}) {
  const [open, setOpen] = useState(false)
  const [pending, executar] = useAcao(() => setOpen(false))
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="rounded-xl text-destructive hover:text-destructive"
          />
        }
      >
        <Ban className="size-4" /> Cancelar pedido
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancelar o pedido?</AlertDialogTitle>
          <AlertDialogDescription>
            {identificacao}: nada foi recebido ainda. O pedido continua na lista
            como cancelado e não pode ser reaberto.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() => executar(() => cancelarPedido(pedidoId))}
          >
            {pending && <Loader2 className="animate-spin" />}
            Cancelar pedido
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function EncerrarComFaltaButton({
  pedidoId,
  identificacao,
  faltam,
}: {
  pedidoId: string
  identificacao: string
  faltam: number
}) {
  const [open, setOpen] = useState(false)
  const [motivo, setMotivo] = useState("")
  const [pending, executar] = useAcao(() => setOpen(false))
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger
        render={<Button variant="outline" size="sm" className="rounded-xl" />}
      >
        <PackageX className="size-4" /> Encerrar com falta
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Encerrar com falta?</AlertDialogTitle>
          <AlertDialogDescription>
            {identificacao}:{" "}
            {faltam === 1 ? "falta 1 peça" : `faltam ${faltam} peças`}. O que já
            entrou no estoque fica, e o pedido não recebe mais nada.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor={`motivo-falta-${pedidoId}`}>Motivo *</Label>
          <Textarea
            id={`motivo-falta-${pedidoId}`}
            rows={2}
            maxLength={300}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder='Ex: "Fornecedor não vai repor"'
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <Button
            disabled={pending || !motivo.trim()}
            onClick={() => executar(() => encerrarComFalta(pedidoId, motivo))}
          >
            {pending && <Loader2 className="animate-spin" />}
            Encerrar pedido
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
