"use client"

import { Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { RegistroHistorico } from "@/server/usuarios"

export function HistoricoDialog({
  nome,
  open,
  onOpenChange,
  registros,
}: {
  nome: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Null enquanto carrega. */
  registros: RegistroHistorico[] | null
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Histórico de acesso</DialogTitle>
          <DialogDescription>{nome}</DialogDescription>
        </DialogHeader>
        {registros === null ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-texto-tenue">
            <Loader2 className="size-4 animate-spin" /> Carregando…
          </p>
        ) : registros.length === 0 ? (
          <p className="py-8 text-center text-sm text-texto-tenue">
            Nenhuma mudança registrada.
          </p>
        ) : (
          <ul
            tabIndex={0}
            aria-label="Registros"
            className="max-h-[60vh] divide-y divide-linha-suave overflow-y-auto"
          >
            {registros.map((r) => (
              <li key={r.id} className="py-3">
                <p className="text-sm font-medium break-words text-texto-forte">
                  {r.oQue}
                </p>
                <p className="mt-0.5 text-xs break-words text-texto-tenue">
                  {r.quando} · por {r.quem}
                </p>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
