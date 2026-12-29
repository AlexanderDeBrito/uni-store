"use client"

import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useEnvio } from "@/components/use-envio"
import { cancelarSolicitacao } from "@/server/solicitacoes"

export function CancelarDialog({
  aberto,
  aoFechar,
  solicitacaoId,
  codigo,
  avisaLider,
}: {
  aberto: boolean
  aoFechar: () => void
  solicitacaoId: string
  codigo: string
  avisaLider: boolean
}) {
  const { onSubmit, pending, erro } = useEnvio(
    (_prev, dados) =>
      cancelarSolicitacao(solicitacaoId, String(dados.get("motivo") ?? "")),
    aoFechar
  )
  const campo = `motivo-${solicitacaoId}`

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar o pedido {codigo}?</DialogTitle>
          <DialogDescription>
            Não dá para desfazer.{" "}
            {avisaLider
              ? "O líder recebe um e-mail com o motivo abaixo."
              : "Pedido antigo, sem e-mail: avise o líder por outro meio."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={campo}>Motivo *</Label>
            <Textarea id={campo} name="motivo" rows={3} maxLength={300} required />
          </div>
          {erro && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {erro}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={aoFechar}>
              Voltar
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Cancelar pedido
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
