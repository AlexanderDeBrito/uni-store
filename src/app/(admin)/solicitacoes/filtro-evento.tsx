"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { NativeSelect } from "@/components/ui/native-select"
import { ORDEM_DOS_STATUS, STATUS_SOLICITACAO } from "@/lib/solicitacao-status"

const STATUS = [
  { value: "", label: "Todos os status" },
  ...ORDEM_DOS_STATUS.map((s) => ({ value: s, label: STATUS_SOLICITACAO[s] })),
]

export function FiltrosSolicitacoes({
  eventos,
  eventoSelecionado,
  statusSelecionado,
}: {
  eventos: { id: string; nome: string }[]
  eventoSelecionado: string
  statusSelecionado: string
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()

  function navegar(chave: string, valor: string) {
    const novos = new URLSearchParams(params.toString())
    if (valor) novos.set(chave, valor)
    else novos.delete(chave)
    const qs = novos.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname)
  }

  return (
    <div className="flex flex-wrap gap-3">
      <div className="w-full max-w-xs">
        <NativeSelect
          value={eventoSelecionado}
          onChange={(e) => navegar("evento", e.target.value)}
          aria-label="Filtrar por evento"
          className="bg-superficie"
        >
          <option value="">Todos os eventos</option>
          {eventos.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nome}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="w-full max-w-[12rem]">
        <NativeSelect
          value={statusSelecionado}
          onChange={(e) => navegar("status", e.target.value)}
          aria-label="Filtrar por status"
          className="bg-superficie"
        >
          {STATUS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  )
}
