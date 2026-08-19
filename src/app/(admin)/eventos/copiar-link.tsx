"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

/**
 * Copia um dos links públicos do evento.
 *
 * São dois: `/r/<slug>` para a reserva individual e `/solicitacao/<slug>` para
 * a solicitação nominal que o líder faz pela congregação inteira.
 */
export function CopiarLink({
  slug,
  base = "r",
  rotulo = "Link de reserva",
}: {
  slug: string
  base?: "r" | "solicitacao"
  rotulo?: string
}) {
  const [copiado, setCopiado] = useState(false)

  async function copiar() {
    const url = `${window.location.origin}/${base}/${slug}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      window.prompt(`Copie o ${rotulo.toLowerCase()}:`, url)
      return
    }
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-xl"
      onClick={copiar}
      title={`Copiar ${rotulo.toLowerCase()}`}
    >
      {copiado ? (
        <>
          <Check className="size-4" /> Copiado!
        </>
      ) : (
        <>
          <Copy className="size-4" /> {rotulo}
        </>
      )}
    </Button>
  )
}
