"use client"

import { useState } from "react"
import { Input } from "@/components/ui/input"

/**
 * Campo numérico que pode ficar vazio enquanto o usuário digita.
 *
 * Um input controlado com `Number(e.target.value) || 0` nunca esvazia: ao
 * apagar tudo o estado vira 0 e o React repõe "0" na tela, obrigando a digitar
 * depois do zero. Aqui o vazio fica na tela até digitar ou sair do campo.
 */
export function InputNumero({
  valor,
  aoMudar,
  min = 0,
  max,
  className,
  ...props
}: {
  valor: number
  aoMudar: (valor: number) => void
  min?: number
  max?: number
  className?: string
} & Omit<
  React.ComponentProps<typeof Input>,
  "value" | "onChange" | "type" | "min" | "max"
>) {
  // Só o vazio é daqui; o número mostrado é sempre o do pai.
  const [vazio, setVazio] = useState(false)

  function limitar(n: number): number {
    let saida = n
    if (min !== undefined) saida = Math.max(min, saida)
    if (max !== undefined) saida = Math.min(max, saida)
    return saida
  }

  return (
    <Input
      {...props}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={vazio ? "" : String(valor)}
      className={className}
      onFocus={(e) => {
        e.target.select() // clicar já seleciona: digitar substitui
        props.onFocus?.(e)
      }}
      onChange={(e) => {
        const bruto = e.target.value

        // Vazio continua vazio na tela; o pai recebe o mínimo.
        if (bruto === "") {
          setVazio(true)
          aoMudar(min ?? 0)
          return
        }

        const numero = Number(bruto)
        if (Number.isNaN(numero)) return

        const limitado = limitar(Math.trunc(numero))
        setVazio(false)
        aoMudar(limitado)
      }}
      onBlur={(e) => {
        setVazio(false)
        props.onBlur?.(e)
      }}
    />
  )
}
