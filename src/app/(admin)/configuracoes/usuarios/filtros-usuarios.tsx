"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { PAPEIS } from "@/lib/constantes"

export function FiltrosUsuarios() {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  // Só o valor de abertura: depois quem manda é o que está digitado.
  const [buscaInicial] = useState(params.get("q") ?? "")
  const busca = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Aplica junto o que estiver digitado na busca, mesmo antes do atraso. */
  function aplicar(mudancas: Record<string, string>) {
    if (timer.current) clearTimeout(timer.current)
    const novo = new URLSearchParams(params)
    const valores = { q: busca.current?.value.trim() ?? "", ...mudancas }
    for (const [chave, valor] of Object.entries(valores)) {
      if (valor) novo.set(chave, valor)
      else novo.delete(chave)
    }
    router.replace(novo.size > 0 ? `${pathname}?${novo}` : pathname)
  }

  function limpar() {
    if (busca.current) busca.current.value = ""
    aplicar({ papel: "", status: "" })
  }

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="w-full space-y-2 sm:w-72">
        <Label htmlFor="filtro-busca">Nome, e-mail ou usuário</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-tenue" />
          <Input
            id="filtro-busca"
            ref={busca}
            defaultValue={buscaInicial}
            onChange={() => {
              if (timer.current) clearTimeout(timer.current)
              timer.current = setTimeout(() => aplicar({}), 350)
            }}
            className="h-10 rounded-xl bg-superficie pl-9"
          />
        </div>
      </div>
      <div className="w-full space-y-2 sm:w-48">
        <Label htmlFor="filtro-papel">Papel</Label>
        <NativeSelect
          id="filtro-papel"
          value={params.get("papel") ?? ""}
          onChange={(e) => aplicar({ papel: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os papéis</option>
          {Object.entries(PAPEIS).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="w-full space-y-2 sm:w-44">
        <Label htmlFor="filtro-status">Status</Label>
        <NativeSelect
          id="filtro-status"
          value={params.get("status") ?? ""}
          onChange={(e) => aplicar({ status: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os status</option>
          <option value="ativo">Ativo</option>
          <option value="revogado">Revogado</option>
        </NativeSelect>
      </div>
      <Button
        type="button"
        variant="ghost"
        className="h-10 rounded-xl"
        onClick={limpar}
      >
        <X className="size-4" /> Limpar filtros
      </Button>
    </div>
  )
}
