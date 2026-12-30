"use client"

import { CampoBusca, LimparFiltros, useFiltros } from "@/components/filtros"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { STATUS_RESERVA } from "@/lib/constantes"

export function FiltrosReservas({
  eventos,
}: {
  eventos: { id: string; nome: string }[]
}) {
  const { params, busca, buscaInicial, aplicar, aoDigitar, limpar } = useFiltros()

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <CampoBusca
        rotulo="Nome, telefone ou código"
        ref={busca}
        defaultValue={buscaInicial}
        onChange={aoDigitar}
      />
      <div className="w-full space-y-2 sm:w-56">
        <Label htmlFor="filtro-evento">Evento</Label>
        <NativeSelect
          id="filtro-evento"
          value={params.get("evento") ?? ""}
          onChange={(e) => aplicar({ evento: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os eventos</option>
          {eventos.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.nome}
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
          {Object.entries(STATUS_RESERVA).map(([valor, rotulo]) => (
            <option key={valor} value={valor}>
              {rotulo}
            </option>
          ))}
        </NativeSelect>
      </div>
      <LimparFiltros onClick={limpar} />
    </div>
  )
}
