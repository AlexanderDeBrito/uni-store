"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { CampoData } from "@/components/campo-data"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { FORMAS_PAGAMENTO } from "@/lib/constantes"

type Opcao = { id: string; nome: string }

export function FiltrosVendas({
  eventos,
  setores,
}: {
  eventos: Opcao[]
  setores: Opcao[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  // Só os valores de abertura: depois quem manda é o que está digitado.
  const [inicial, setInicial] = useState({
    q: params.get("q") ?? "",
    de: params.get("de") ?? "",
    ate: params.get("ate") ?? "",
    rodada: 0,
  })
  const busca = useRef<HTMLInputElement>(null)
  const de = useRef<HTMLInputElement>(null)
  const ate = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Aplica junto o que estiver digitado, e volta para a primeira página. */
  function aplicar(mudancas: Record<string, string>) {
    if (timer.current) clearTimeout(timer.current)
    const novo = new URLSearchParams(params)
    const valores = {
      q: busca.current?.value.trim() ?? "",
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
    if (busca.current) busca.current.value = ""
    // Rodada nova remonta os campos de data, agora vazios.
    setInicial((i) => ({ ...i, de: "", ate: "", rodada: i.rodada + 1 }))
    aplicar({ de: "", ate: "", forma: "", evento: "", setor: "" })
  }

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="w-full space-y-2 sm:w-64">
        <Label htmlFor="filtro-busca">Nome ou CPF</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-texto-tenue" />
          <Input
            id="filtro-busca"
            ref={busca}
            defaultValue={inicial.q}
            onChange={() => {
              if (timer.current) clearTimeout(timer.current)
              timer.current = setTimeout(() => aplicar({}), 350)
            }}
            className="h-10 rounded-xl bg-superficie pl-9"
          />
        </div>
      </div>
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
      <div className="w-full space-y-2 sm:w-44">
        <Label htmlFor="filtro-forma">Forma de pagamento</Label>
        <NativeSelect
          id="filtro-forma"
          value={params.get("forma") ?? ""}
          onChange={(e) => aplicar({ forma: e.target.value })}
          className="h-10 rounded-xl bg-superficie"
        >
          <option value="">Todas as formas</option>
          {FORMAS_PAGAMENTO.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="w-full space-y-2 sm:w-52">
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
        <Label htmlFor="filtro-setor">Setor</Label>
        <NativeSelect
          id="filtro-setor"
          value={params.get("setor") ?? ""}
          onChange={(e) => aplicar({ setor: e.target.value })}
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
