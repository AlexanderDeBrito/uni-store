"use client"

import { useActionState } from "react"
import { Loader2, Lock, UserRound } from "lucide-react"
import { CampoSenha } from "@/components/campo-senha"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { estadoInicial } from "@/server/action-state"
import { login } from "./actions"

/** Campo escuro de contorno fino, com ícone à esquerda. */
const CAMPO =
  "h-[52px] rounded-[10px] border-[#2A2A2A] bg-transparent px-11 text-[15px] " +
  "text-white placeholder:text-[#6B6B6B] md:text-[15px] " +
  "focus-visible:border-primary focus-visible:ring-primary/20"

const ROTULO = "text-[13px] font-normal text-[#B0B0B0]"

export function LoginForm() {
  const [state, action, pending] = useActionState(login, estadoInicial)

  return (
    <form action={action} className="mt-12 w-full">
      <div className="mb-[22px] flex flex-col gap-2">
        <Label htmlFor="email" className={ROTULO}>
          E-mail ou usuário
        </Label>
        <div className="relative flex items-center">
          <UserRound className="pointer-events-none absolute left-4 z-10 size-3.5 text-[#6B6B6B]" />
          <Input
            id="email"
            name="email"
            type="text"
            placeholder="nome@exemplo.com ou seu usuário"
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="username"
            required
            autoFocus
            className={CAMPO}
          />
        </div>
      </div>

      <div className="mb-7 flex flex-col gap-2">
        <Label htmlFor="senha" className={ROTULO}>
          Senha
        </Label>
        <div className="relative flex items-center">
          <Lock className="pointer-events-none absolute left-4 z-10 size-3.5 text-[#6B6B6B]" />
          <CampoSenha
            id="senha"
            name="senha"
            placeholder="••••••••"
            autoComplete="current-password"
            required
            className={CAMPO}
          />
        </div>
      </div>

      {state.message && !state.ok && (
        <p role="alert" className="mb-4 text-sm font-medium text-destructive">
          {state.message}
        </p>
      )}

      <Button
        type="submit"
        disabled={pending}
        className="h-[52px] w-full rounded-[10px] text-[15px] font-bold tracking-[0.06em] transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(255,130,1,0.28)] active:translate-y-0 active:shadow-none"
      >
        {pending && <Loader2 className="animate-spin" />}
        Entrar
      </Button>
    </form>
  )
}
