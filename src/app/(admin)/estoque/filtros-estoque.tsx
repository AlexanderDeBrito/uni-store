"use client"

import { CampoBusca, LimparFiltros, useFiltros } from "@/components/filtros"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"

export function FiltrosEstoque({
  produtos,
  resultados,
}: {
  produtos: { id: string; nome: string }[]
  resultados: number
}) {
  const { params, busca, buscaInicial, aplicar, aoDigitar, limpar } = useFiltros()

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <CampoBusca
        rotulo="Nome do produto"
        ref={busca}
        defaultValue={buscaInicial}
        onChange={aoDigitar}
      />
      <div className="w-full space-y-2 sm:w-64">
        <Label htmlFor="filtro-produto">Produto</Label>
        <NativeSelect
          id="filtro-produto"
          value={params.get("produto") ?? ""}
          onChange={(e) => aplicar({ produto: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os produtos</option>
          {produtos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </NativeSelect>
      </div>
      <LimparFiltros onClick={limpar} />
      <span role="status" className="ml-auto pb-2.5 text-sm text-texto-fraco">
        {resultados} variaç{resultados === 1 ? "ão" : "ões"}
      </span>
    </div>
  )
}
