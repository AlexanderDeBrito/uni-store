"use client"

import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useEnvio } from "@/components/use-envio"
import type { ActionState } from "@/server/action-state"

/**
 * Corpo dos diálogos de cadastro: campos, erro do servidor e o par
 * Cancelar/Salvar. Dando certo, avisa e fecha.
 */
export function FormularioDialogo({
  acao,
  aoFechar,
  children,
}: {
  acao: (prev: ActionState, dados: FormData) => Promise<ActionState>
  aoFechar: () => void
  children: React.ReactNode
}) {
  const { onSubmit, pending, erro } = useEnvio(acao, aoFechar)

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {children}
      {erro && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {erro}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Salvar
        </Button>
      </div>
    </form>
  )
}