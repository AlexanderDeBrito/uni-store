"use client"

import { useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Search, X } from "lucide-react"
import { CampoData } from "@/components/campo-data"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { ORDEM_DOS_STATUS, STATUS_SOLICITACAO } from "@/lib/solicitacao-status"

type Opcao = { id: string; nome: string }

const STATUS = ORDEM_DOS_STATUS.map((s) => ({ id: s, nome: STATUS_SOLICITACAO[s] }))
const AO_LIMPAR = ["de", "ate", "evento", "setor", "congregacao", "status", "responsavel"]

export function FiltrosSolicitacoes({
  eventos,
  setores,
  congregacoes,
  responsaveis,
}: {
  eventos: Opcao[]
  setores: Opcao[]
  congregacoes: (Opcao & { setorId: string })[]
  responsaveis: Opcao[]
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
    aplicar(Object.fromEntries(AO_LIMPAR.map((chave) => [chave, ""])))
  }

  const setor = params.get("setor") ?? ""
  const seletor = (
    chave: string,
    rotulo: string,
    todos: string,
    opcoes: Opcao[],
    mudancas: Record<string, string> = {}
  ) => (
    <div className="w-full space-y-2 sm:w-52">
      <Label htmlFor={`filtro-${chave}`}>{rotulo}</Label>
      <NativeSelect
        id={`filtro-${chave}`}
        value={params.get(chave) ?? ""}
        onChange={(e) => aplicar({ ...mudancas, [chave]: e.target.value })}
        className="h-10 rounded-xl bg-superficie"
      >
        <option value="">{todos}</option>
        {opcoes.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nome}
          </option>
        ))}
      </NativeSelect>
    </div>
  )

  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="w-full space-y-2 sm:w-80">
        <Label htmlFor="filtro-busca">Protocolo, líder, e-mail ou congregação</Label>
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
      {seletor("evento", "Campanha", "Todas as campanhas", eventos)}
      {/* Trocar o setor solta a congregação, que pode ser de outro. */}
      {seletor("setor", "Setor", "Todos os setores", setores, { congregacao: "" })}
      {seletor(
        "congregacao",
        "Congregação",
        "Todas as congregações",
        setor ? congregacoes.filter((c) => c.setorId === setor) : congregacoes
      )}
      {seletor("status", "Status", "Todos os status", STATUS)}
      {seletor("responsavel", "Quem enviou", "Todas as pessoas", responsaveis)}
      <div className="grid w-full grid-cols-2 gap-3 sm:w-80">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="filtro-de">Enviado de</Label>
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
