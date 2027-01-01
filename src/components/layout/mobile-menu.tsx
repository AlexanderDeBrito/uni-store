"use client"

import { useState } from "react"
import { Menu } from "lucide-react"
import { MenuUsuario, type UsuarioDoMenu } from "@/app/(admin)/menu-usuario"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import type { GrupoNav } from "@/lib/navegacao"
import { Marca } from "./marca"
import { NavLinks } from "./nav-links"

export function MobileMenu({
  grupos,
  usuario,
  alertaPedidos = 0,
}: {
  grupos: GrupoNav[]
  usuario: UsuarioDoMenu
  alertaPedidos?: number
}) {
  const [open, setOpen] = useState(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label="Abrir menu"
            data-tour="menu-celular"
            className="text-white hover:bg-white/10 hover:text-white"
          />
        }
      >
        <Menu className="size-5" />
      </SheetTrigger>
      <SheetContent
        side="left"
        className="rolagem-escura w-72 border-white/10 bg-neutral-950 p-4 text-white"
      >
        <SheetHeader className="p-0 pb-4">
          <SheetTitle className="flex items-center gap-2.5 text-left text-sm font-semibold tracking-[0.18em] text-white">
            <Marca tamanho={28} />
            UNI STORE
          </SheetTitle>
        </SheetHeader>
        <NavLinks
          grupos={grupos}
          onNavigate={() => setOpen(false)}
          alertaPedidos={alertaPedidos}
        />
        <div className="mt-auto border-t border-white/10 pt-4">
          <MenuUsuario {...usuario} onNavigate={() => setOpen(false)} />
        </div>
      </SheetContent>
    </Sheet>
  )
}
