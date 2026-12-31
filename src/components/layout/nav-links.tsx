"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Boxes,
  Building2,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  ListChecks,
  Package,
  Settings,
  ShoppingCart,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react"
import { hrefAtivo, type GrupoNav, type IconeNav } from "@/lib/navegacao"
import { cn } from "@/lib/utils"

const ICONES: Record<IconeNav, LucideIcon> = {
  dashboard: LayoutDashboard,
  vendas: ShoppingCart,
  produtos: Package,
  estoque: Boxes,
  pedidos: ClipboardList,
  eventos: CalendarDays,
  solicitacoes: ListChecks,
  reservas: Ticket,
  setores: Building2,
  congregacoes: Users,
  configuracoes: Settings,
}

/** Navegação da sidebar/menu — desenhada para fundo escuro (neutral-950). */
export function NavLinks({
  grupos,
  onNavigate,
  alertaPedidos = 0,
}: {
  /** Já filtrados pelo papel, no servidor (ver montarNavegacao). */
  grupos: GrupoNav[]
  onNavigate?: () => void
  alertaPedidos?: number
}) {
  const aceso = hrefAtivo(
    usePathname(),
    grupos.flatMap((g) => g.itens.map((i) => i.href))
  )

  return (
    <nav aria-label="Principal" data-tour="menu" className="space-y-5 lg:space-y-4">
      {grupos.map((grupo, i) => (
        <div key={grupo.titulo ?? i} className="space-y-1">
          {grupo.titulo && (
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-neutral-400">
              {grupo.titulo}
            </p>
          )}
          {grupo.itens.map(({ href, label, icone }) => {
            const Icon = ICONES[icone]
            const ativo = href === aceso
            const mostrarAlerta = href === "/pedidos" && alertaPedidos > 0
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium lg:py-2 transition-colors",
                  ativo
                    ? "bg-primary text-neutral-950"
                    : "text-neutral-400 hover:bg-white/10 hover:text-white"
                )}
              >
                <Icon
                  className={cn(
                    "size-4 shrink-0",
                    ativo ? "text-neutral-950" : "text-neutral-500"
                  )}
                />
                <span className="flex-1 truncate">{label}</span>
                {mostrarAlerta && (
                  <span
                    className="flex size-5 shrink-0 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-white"
                    title={`${alertaPedidos} pedido(s) em atraso`}
                  >
                    {alertaPedidos}
                  </span>
                )}
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
