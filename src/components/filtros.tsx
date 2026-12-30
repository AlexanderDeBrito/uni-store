"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

/** Filtros guardados na URL, com um campo de busca digitado. */
export function useFiltros() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  // Só o valor de abertura: depois quem manda é o que está digitado.
  const [buscaInicial] = useState(params.get("q") ?? "")
  const busca = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Aplica junto o que estiver digitado na busca, mesmo antes do atraso. */
  function aplicar(mudancas: Record<string, string> = {}) {
    if (timer.current) clearTimeout(timer.current)
    const novo = new URLSearchParams(params)
    const valores = { q: busca.current?.value.trim() ?? "", ...mudancas }
    for (const [chave, valor] of Object.entries(valores)) {
      if (valor) novo.set(chave, valor)
      else novo.delete(chave)
    }
    router.replace(novo.size > 0 ? `${pathname}?${novo}` : pathname)
  }

  function aoDigitar() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => aplicar(), 350)
  }

  function limpar() {
    if (timer.current) clearTimeout(timer.current)
    if (busca.current) busca.current.value = ""
    router.replace(pathname)
  }

  return { params, busca, buscaInicial, aplicar, aoDigitar, limpar }
}

export function CampoBusca({
  rotulo,
  ...props
}: { rotulo: string } & Pick<
  React.ComponentProps<typeof Input>,
  "ref" | "defaultValue" | "onChange"
>) {
  return (
    <div className="w-full space-y-2 sm:w-72">
      <Label htmlFor="filtro-busca">{rotulo}</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-tenue" />
        <Input
          id="filtro-busca"
          className="h-10 rounded-xl bg-superficie pl-9"
          {...props}
        />
      </div>
    </div>
  )
}

export function LimparFiltros({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="h-10 rounded-xl"
      onClick={onClick}
    >
      <X className="size-4" /> Limpar filtros
    </Button>
  )
}
