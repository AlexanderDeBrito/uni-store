"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { X } from "lucide-react"
import { CampoData } from "@/components/campo-data"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { ORIGENS_MOVIMENTACAO, TIPOS_MOVIMENTACAO } from "@/lib/constantes"

export function FiltrosMovimentacoes({
  produtos,
}: {
  produtos: {
    id: string
    nome: string
    variacoes: { id: string; nome: string }[]
  }[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  // Só os valores de abertura: depois quem manda é o que está digitado.
  const [inicial, setInicial] = useState({
    de: params.get("de") ?? "",
    ate: params.get("ate") ?? "",
    rodada: 0,
  })
  const de = useRef<HTMLInputElement>(null)
  const ate = useRef<HTMLInputElement>(null)

  /** Aplica junto as datas digitadas, e volta para a primeira página. */
  function aplicar(mudancas: Record<string, string>) {
    const novo = new URLSearchParams(params)
    const valores = {
      de: de.current?.value ?? "",
      ate: ate.current?.value ?? "",
      pagina: "",
      ...mudancas,
    }
    for (const [chave, valor] of Object.entries(valores)) {
      if (valor) novo.set(chave, valor)
      else novo.delete(chave)
    }
    router.replace(novo.size > 0 ? `${pathname}?${novo}` : pathname)
  }

  function limpar() {
    // Rodada nova remonta os campos de data, agora vazios.
    setInicial((i) => ({ de: "", ate: "", rodada: i.rodada + 1 }))
    aplicar({ de: "", ate: "", tipo: "", origem: "", produto: "" })
  }

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="grid w-full grid-cols-2 gap-3 sm:w-80">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="filtro-de">De</Label>
          <CampoData
            key={inicial.rodada}
            id="filtro-de"
            nativoRef={de}
            defaultValue={inicial.de}
            aoMudar={(iso) => aplicar({ de: iso })}
            className="h-10 rounded-xl bg-superficie"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="filtro-ate">Até</Label>
          <CampoData
            key={inicial.rodada}
            id="filtro-ate"
            nativoRef={ate}
            defaultValue={inicial.ate}
            aoMudar={(iso) => aplicar({ ate: iso })}
            className="h-10 rounded-xl bg-superficie"
          />
        </div>
      </div>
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
            <optgroup key={p.id} label={p.nome}>
              <option value={p.id}>{p.nome} (todas as variações)</option>
              {p.variacoes.map((v) => (
                <option key={v.id} value={v.id}>
                  {p.nome} {v.nome}
                </option>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
      </div>
      <div className="w-full space-y-2 sm:w-40">
        <Label htmlFor="filtro-tipo">Tipo</Label>
        <NativeSelect
          id="filtro-tipo"
          value={params.get("tipo") ?? ""}
          onChange={(e) => aplicar({ tipo: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todos os tipos</option>
          {Object.entries(TIPOS_MOVIMENTACAO).map(([valor, { label }]) => (
            <option key={valor} value={valor}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="w-full space-y-2 sm:w-56">
        <Label htmlFor="filtro-origem">Origem</Label>
        <NativeSelect
          id="filtro-origem"
          value={params.get("origem") ?? ""}
          onChange={(e) => aplicar({ origem: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todas as origens</option>
          {Object.entries(ORIGENS_MOVIMENTACAO).map(([valor, label]) => (
            <option key={valor} value={valor}>
              {label}
            </option>
          ))}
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
