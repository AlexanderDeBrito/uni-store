"use client"

import { startTransition, useActionState } from "react"
import { toast } from "sonner"
import { estadoInicial, type ActionState } from "@/server/action-state"

/**
 * Envio de formulário dentro de diálogo. Diferente de `<form action>`, não
 * limpa os campos quando o servidor recusa: a pessoa corrige só o que faltou.
 */
export function useEnvio(
  acao: (prev: ActionState, dados: FormData) => Promise<ActionState>,
  aoDarCerto: () => void
) {
  const [state, enviar, pending] = useActionState(
    async (prev: ActionState, dados: FormData) => {
      try {
        const res = await acao(prev, dados)
        if (res.ok) {
          toast.success(res.message)
          aoDarCerto()
        }
        return res
      } catch {
        return {
          ok: false,
          message: "Sem resposta do sistema. Confira a lista antes de repetir.",
        }
      }
    },
    estadoInicial
  )

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const dados = new FormData(e.currentTarget)
    startTransition(() => enviar(dados))
  }

  return { onSubmit, pending, erro: state.ok ? undefined : state.message }
}
