"use client"

import { useActionState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SENHA_MINIMA } from "@/lib/constantes"
import { estadoInicial, type ActionState } from "@/server/action-state"

/** Troca da própria senha. Dando certo, a action leva ao login. */
export function SenhaForm({
  salvar,
  pedirAtual = false,
}: {
  salvar: (prev: ActionState, formData: FormData) => Promise<ActionState>
  pedirAtual?: boolean
}) {
  const [state, action, pending] = useActionState(salvar, estadoInicial)

  return (
    <form action={action} className="space-y-4">
      {pedirAtual && (
        <div className="space-y-2">
          <Label htmlFor="senha-atual">Senha atual *</Label>
          <Input
            id="senha-atual"
            name="atual"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="senha-nova">Nova senha *</Label>
        <Input
          id="senha-nova"
          name="nova"
          type="password"
          autoComplete="new-password"
          minLength={SENHA_MINIMA}
          aria-describedby="senha-regra"
          required
        />
        <p id="senha-regra" className="text-xs text-texto-tenue">
          Pelo menos {SENHA_MINIMA} caracteres, diferente da atual.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="senha-confirmacao">Repita a nova senha *</Label>
        <Input
          id="senha-confirmacao"
          name="confirmacao"
          type="password"
          autoComplete="new-password"
          required
        />
      </div>
      {!state.ok && state.message && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {state.message}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Alterar senha
        </Button>
      </div>
    </form>
  )
}
