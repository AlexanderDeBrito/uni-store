"use client"

import { useEffect } from "react"
import { mensagemDoCampo } from "@/lib/validacao-nativa"

type Campo = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** Traduz os balões de validação do navegador em todos os formulários. */
export function ValidacaoEmPortugues() {
  useEffect(() => {
    // Só os que esta tela marcou: o erro próprio de um campo não é nosso.
    const marcados = new Set<Campo>()

    function aoRecusar(e: Event) {
      const campo = e.target as Campo
      if (campo.validity.customError) return
      campo.setCustomValidity(mensagemDoCampo(campo))
      marcados.add(campo)
    }
    // A marca torna o campo inválido por si só. Sai antes da próxima
    // conferência: ao digitar e no clique de enviar (Enter também gera um).
    function limpar() {
      marcados.forEach((campo) => campo.setCustomValidity(""))
      marcados.clear()
    }

    document.addEventListener("invalid", aoRecusar, true)
    document.addEventListener("input", limpar, true)
    document.addEventListener("click", limpar, true)
    return () => {
      document.removeEventListener("invalid", aoRecusar, true)
      document.removeEventListener("input", limpar, true)
      document.removeEventListener("click", limpar, true)
      limpar()
    }
  }, [])

  return null
}
