"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"

const abas = [
  { href: "/produtos", label: "Produtos" },
  { href: "/produtos/modelos", label: "Modelos" },
]

export function ProdutosTabs() {
  const pathname = usePathname()

  return (
    <div className="mb-5 inline-flex gap-1 rounded-xl bg-muted p-1">
      {abas.map((aba) => {
        const ativo = pathname === aba.href
        return (
          <Link
            key={aba.href}
            href={aba.href}
            aria-current={ativo ? "page" : undefined}
            className={cn(
              "rounded-lg px-4 py-1.5 text-sm font-medium transition-colors",
              ativo
                ? "bg-superficie text-texto-forte shadow-sm"
                : "text-texto-fraco hover:text-texto-forte"
            )}
          >
            {aba.label}
          </Link>
        )
      })}
    </div>
  )
}
