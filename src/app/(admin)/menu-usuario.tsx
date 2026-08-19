"use client"

import { useTheme } from "next-themes"
import { LogOut, Moon, Sun } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { logout } from "./actions"

/**
 * Menu do usuário no rodapé da sidebar: identifica quem está logado, troca o
 * tema e desloga.
 *
 * O estado visual do seletor de tema é resolvido por CSS (`dark:`), não por
 * JavaScript. O next-themes só sabe o tema depois da hidratação, então ler
 * `resolvedTheme` no render causaria divergência entre servidor e cliente —
 * com CSS o botão certo já nasce aceso.
 */
export function MenuUsuario({
  nome,
  email,
}: {
  nome: string | null | undefined
  email: string | null | undefined
}) {
  const { setTheme } = useTheme()
  const inicial = nome?.charAt(0).toUpperCase() ?? "A"

  const opcao =
    "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors"

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label="Abrir menu do usuário"
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/10"
          />
        }
      >
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">
          {inicial}
        </span>
        <span
          className="truncate text-xs font-medium text-neutral-200"
          title={nome ?? undefined}
        >
          {nome}
        </span>
      </DropdownMenuTrigger>

      <DropdownMenuContent side="top" align="start" className="w-60 p-1.5">
        <div className="px-2 py-2">
          <p className="truncate text-sm font-semibold">{nome}</p>
          <p className="truncate text-xs text-muted-foreground">{email}</p>
        </div>

        <DropdownMenuSeparator />

        {/* Não é um item de menu: clicar aqui troca o tema sem fechar o menu. */}
        <div className="flex items-center gap-2 px-2 py-2">
          <div className="flex flex-1 gap-1 rounded-lg bg-muted p-1">
            <button
              type="button"
              onClick={() => setTheme("light")}
              aria-label="Modo claro"
              className={cn(
                opcao,
                "bg-primary text-primary-foreground dark:bg-transparent dark:text-muted-foreground dark:hover:text-foreground"
              )}
            >
              <Sun className="size-3.5" /> Claro
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              aria-label="Modo escuro"
              className={cn(
                opcao,
                "text-muted-foreground hover:text-foreground dark:bg-primary dark:text-primary-foreground dark:hover:text-primary-foreground"
              )}
            >
              <Moon className="size-3.5" /> Escuro
            </button>
          </div>
        </div>

        <DropdownMenuSeparator />

        <form action={logout}>
          <DropdownMenuItem
            render={<button type="submit" className="w-full" />}
            className="text-destructive data-highlighted:text-destructive"
          >
            <LogOut className="size-4" /> Sair
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
