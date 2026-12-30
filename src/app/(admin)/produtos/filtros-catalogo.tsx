"use client"

import { CampoBusca, LimparFiltros, useFiltros } from "@/components/filtros"
import { cn } from "@/lib/utils"
import { CATEGORIAS } from "@/lib/produto"

export function FiltrosCatalogo({ resultados }: { resultados: number }) {
  const { params, busca, buscaInicial, aplicar, aoDigitar, limpar } = useFiltros()

  const categoriaAtual = params.get("categoria") ?? ""

  return (
    <div className="mb-5 space-y-3">
      <div role="group" aria-labelledby="filtro-categoria" className="space-y-2">
        <p id="filtro-categoria" className="text-sm leading-none font-medium">
          Categoria
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={categoriaAtual === ""}
            onClick={() => aplicar({ categoria: "" })}
            className={cn(
              "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
              categoriaAtual === ""
                ? "bg-neutral-900 text-white"
                : "bg-muted text-texto-medio hover:bg-neutral-200"
            )}
          >
            Todos
          </button>
          {CATEGORIAS.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={categoriaAtual === c.value}
              onClick={() => aplicar({ categoria: c.value })}
              title={c.descricao}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                categoriaAtual === c.value
                  ? "bg-neutral-900 text-white"
                  : "bg-muted text-texto-medio hover:bg-neutral-200"
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <CampoBusca
          rotulo="Nome do produto"
          ref={busca}
          defaultValue={buscaInicial}
          onChange={aoDigitar}
        />
        <LimparFiltros onClick={limpar} />
        <span role="status" className="ml-auto pb-2.5 text-sm text-texto-fraco">
          {resultados} produto{resultados === 1 ? "" : "s"}
        </span>
      </div>
    </div>
  )
}
