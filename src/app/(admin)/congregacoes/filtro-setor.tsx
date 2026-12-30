"use client"

import { usePathname, useRouter } from "next/navigation"
import { LimparFiltros } from "@/components/filtros"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"

export function FiltroSetor({
  setores,
  setorSelecionado,
}: {
  setores: { id: string; nome: string }[]
  setorSelecionado: string
}) {
  const router = useRouter()
  const pathname = usePathname()

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full space-y-2 sm:w-72">
        <Label htmlFor="filtro-setor">Setor</Label>
        <NativeSelect
          value={setorSelecionado}
          onChange={(e) => {
            const v = e.target.value
            router.replace(v ? `${pathname}?setor=${v}` : pathname)
          }}
          id="filtro-setor"
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os setores</option>
          {setores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nome}
            </option>
          ))}
        </NativeSelect>
      </div>
      <LimparFiltros onClick={() => router.replace(pathname)} />
    </div>
  )
}
