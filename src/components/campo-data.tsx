"use client"

import { useEffect, useRef, useState } from "react"
import { CalendarDays } from "lucide-react"
import { Input } from "@/components/ui/input"
import {
  digitadaParaIso,
  isoParaDigitada,
  mascararData,
} from "@/lib/data-digitada"
import { cn } from "@/lib/utils"

/**
 * Data em dd/mm/aaaa (com `comHora`, dd/mm/aaaa hh:mm) em qualquer navegador: o
 * campo nativo mostra o formato do idioma do navegador, não o da página.
 *
 * O nativo continua aqui, invisível: é ele que leva o `name` e o valor no mesmo
 * formato de sempre ("aaaa-mm-dd"), e é dele o calendário que o botão abre.
 */
export function CampoData({
  id,
  name,
  comHora = false,
  defaultValue = "",
  max,
  required,
  aoMudar,
  nativoRef,
  className,
}: {
  id: string
  name?: string
  comHora?: boolean
  /** No formato do servidor, como o valor enviado. */
  defaultValue?: string
  /** Última data aceita, no formato do servidor. */
  max?: string
  required?: boolean
  /** Chamado com a data completa ou, ao esvaziar, com "". */
  aoMudar?: (iso: string) => void
  /** O campo que guarda o valor no formato do servidor. */
  nativoRef?: React.RefObject<HTMLInputElement | null>
  className?: string
}) {
  const [texto, setTexto] = useState(() => isoParaDigitada(defaultValue))
  const [saiu, setSaiu] = useState(false)
  const visivel = useRef<HTMLInputElement>(null)
  const proprio = useRef<HTMLInputElement>(null)
  const nativo = nativoRef ?? proprio
  const avisado = useRef(defaultValue)

  const formato = comHora ? "dd/mm/aaaa hh:mm" : "dd/mm/aaaa"
  const iso = digitadaParaIso(texto, comHora)
  let erro = ""
  if (texto && !iso) erro = `Data inválida. Use ${formato}.`
  else if (iso && max && iso > max) erro = `Use até ${isoParaDigitada(max)}.`

  // Impede o envio do formulário com a data pela metade.
  useEffect(() => {
    visivel.current?.setCustomValidity(erro)
  }, [erro])

  function mudar(novo: string) {
    setTexto(novo)
    const novoIso = digitadaParaIso(novo, comHora)
    if (novo && !novoIso) return // ainda digitando
    if (novoIso === avisado.current) return
    avisado.current = novoIso
    aoMudar?.(novoIso)
  }

  function abrirCalendario() {
    try {
      nativo.current?.showPicker()
    } catch {
      visivel.current?.focus() // navegador sem calendário: segue digitando
    }
  }

  return (
    <div>
      <div className="relative">
        <Input
          id={id}
          ref={visivel}
          value={texto}
          onChange={(e) => {
            const novo = e.target.value
            // Apagando, a máscara recolocaria a barra ou mudaria o que ficou.
            // Pelo tipo da edição, não pelo tamanho: digitar por cima de uma
            // data selecionada também encurta o texto.
            const apagando = (
              e.nativeEvent as InputEvent
            ).inputType?.startsWith("delete")
            mudar(apagando ? novo : mascararData(novo, comHora))
          }}
          onFocus={() => setSaiu(false)}
          onBlur={() => setSaiu(true)}
          inputMode="numeric"
          autoComplete="off"
          placeholder={formato}
          required={required}
          aria-invalid={saiu && erro !== ""}
          aria-describedby={saiu && erro ? `${id}-erro` : undefined}
          className={cn("pr-9", className)}
        />
        <input
          ref={nativo}
          type={comHora ? "datetime-local" : "date"}
          name={name}
          value={iso}
          max={max}
          onChange={(e) => mudar(isoParaDigitada(e.target.value))}
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-0 h-full w-9 opacity-0"
        />
        <button
          type="button"
          onClick={abrirCalendario}
          aria-label="Abrir calendário"
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg text-texto-fraco transition-colors outline-none hover:text-texto-forte focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <CalendarDays className="size-4" />
        </button>
      </div>
      {saiu && erro && (
        <p id={`${id}-erro`} role="alert" className="mt-1 text-xs text-destructive">
          {erro}
        </p>
      )}
    </div>
  )
}
