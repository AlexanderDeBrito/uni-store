"use client"

import { Copy } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"

/** O texto já vem pronto do servidor, com as células neutralizadas. */
export function CopiarTabela({ texto }: { texto: string }) {
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      toast.success("Tabela copiada. Cole na planilha ou na mensagem.")
    } catch {
      toast.error("Não foi possível copiar.")
    }
  }

  return (
    <Button variant="outline" className="rounded-xl" onClick={copiar}>
      <Copy className="size-4" /> Copiar tabela
    </Button>
  )
}
