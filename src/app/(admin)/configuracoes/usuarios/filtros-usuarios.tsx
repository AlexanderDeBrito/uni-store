"use client"

import { CampoBusca, LimparFiltros, useFiltros } from "@/components/filtros"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { PAPEIS } from "@/lib/constantes"

export function FiltrosUsuarios() {
  const { params, busca, buscaInicial, aplicar, aoDigitar, limpar } = useFiltros()

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <CampoBusca
        rotulo="Nome, e-mail ou usuário"
        ref={busca}
        defaultValue={buscaInicial}
        onChange={aoDigitar}
      />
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
      <LimparFiltros onClick={limpar} />
    </div>
  )
}
