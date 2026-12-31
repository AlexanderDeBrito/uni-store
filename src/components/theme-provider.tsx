"use client"

import { usePathname } from "next/navigation"
import { ThemeProvider as NextThemes } from "next-themes"
import { temaFixo } from "@/lib/tema"

/**
 * Tema claro/escuro.
 *
 * `attribute="class"` faz o next-themes pôr `.dark` no <html>, que é o gatilho
 * do `@custom-variant dark` do globals.css. O script dele roda antes da
 * hidratação, então não há piscada de tema errado no carregamento.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemes
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      forcedTheme={temaFixo(usePathname())}
      disableTransitionOnChange
    >
      {children}
    </NextThemes>
  )
}
