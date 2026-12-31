"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"

export function PaginacaoVendas({
  pagina,
  paginas,
}: {
  pagina: number
  paginas: number
}) {
  const pathname = usePathname()
  const params = useSearchParams()

  function href(destino: number) {
    const novo = new URLSearchParams(params)
    novo.set("pagina", String(destino))
    return `${pathname}?${novo}`
  }

  return (
    <nav
      aria-label="Páginas do histórico"
      className="mt-4 flex items-center justify-between gap-3"
    >
      {pagina > 1 ? (
        <Button
          variant="outline"
          className="rounded-xl"
          nativeButton={false}
          render={<Link href={href(pagina - 1)} />}
        >
          <ChevronLeft className="size-4" /> Anterior
        </Button>
      ) : (
        <Button variant="outline" className="rounded-xl" disabled>
          <ChevronLeft className="size-4" /> Anterior
        </Button>
      )}
      <p className="text-sm text-texto-fraco">
        Página {pagina} de {paginas}
      </p>
      {pagina < paginas ? (
        <Button
          variant="outline"
          className="rounded-xl"
          nativeButton={false}
          render={<Link href={href(pagina + 1)} />}
        >
          Próxima <ChevronRight className="size-4" />
        </Button>
      ) : (
        <Button variant="outline" className="rounded-xl" disabled>
          Próxima <ChevronRight className="size-4" />
        </Button>
      )}
    </nav>
  )
}
