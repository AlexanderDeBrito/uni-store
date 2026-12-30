"use client"

import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

/** Campo de senha com o botão de mostrar e ocultar. */
export function CampoSenha({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type">) {
  const [visivel, setVisivel] = useState(false)
  const Icone = visivel ? EyeOff : Eye

  return (
    <div className="relative w-full">
      <Input
        {...props}
        type={visivel ? "text" : "password"}
        className={cn("pr-11", className)}
      />
      <button
        type="button"
        onClick={() => setVisivel((v) => !v)}
        aria-label={visivel ? "Ocultar senha" : "Mostrar senha"}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-texto-fraco transition-colors outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <Icone className="size-4" />
      </button>
    </div>
  )
}
