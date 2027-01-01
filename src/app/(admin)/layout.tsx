import { LogOut } from "lucide-react"
import { exigir } from "@/lib/auth"
import { PAPEIS, PEDIDO_ABERTO } from "@/lib/constantes"
import { inicioDeHoje } from "@/lib/data"
import { db } from "@/lib/db"
import { montarNavegacao } from "@/lib/navegacao"
import { montarOnboarding } from "@/lib/onboarding"
import { pode } from "@/lib/permissoes"
import { Button } from "@/components/ui/button"
import { NavLinks } from "@/components/layout/nav-links"
import { MobileMenu } from "@/components/layout/mobile-menu"
import { Marca } from "@/components/layout/marca"
import { Onboarding } from "@/components/onboarding"
import { MenuUsuario } from "./menu-usuario"
import { logout } from "./actions"

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const usuario = await exigir("dashboard.ver")
  const grupos = montarNavegacao(usuario.papel)
  const usuarioDoMenu = {
    nome: usuario.nome,
    email: usuario.email,
    papel: PAPEIS[usuario.papel],
  }

  // Badge de pedidos de produção vencidos e ainda não recebidos.
  const alertaPedidos = pode(usuario.papel, "producao.ver")
    ? await db.pedidoProducao.count({
        where: {
          status: { in: PEDIDO_ABERTO },
          dataPrevisaoEntrega: { lt: inicioDeHoje() },
        },
      })
    : 0

  return (
    <div className="flex min-h-screen w-full bg-fundo-app">
      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[230px] flex-col bg-sidebar lg:flex">
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <Marca tamanho={32} priority />
          <span className="text-sm font-semibold tracking-[0.18em] text-white">
            UNI STORE
          </span>
        </div>
        <div className="rolagem-escura min-h-0 flex-1 px-3 py-3">
          <NavLinks grupos={grupos} alertaPedidos={alertaPedidos} />
        </div>
        <div className="border-t border-white/10 px-3 py-3">
          <MenuUsuario {...usuarioDoMenu} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-[230px]">
        {/* Header mobile */}
        <header className="sticky top-0 z-30 flex items-center gap-2 bg-sidebar px-3 py-2 text-white lg:hidden">
          <MobileMenu
            grupos={grupos}
            usuario={usuarioDoMenu}
            alertaPedidos={alertaPedidos}
          />
          <Marca tamanho={26} priority />
          <span className="text-sm font-semibold tracking-[0.18em]">
            UNI STORE
          </span>
          <form action={logout} className="ml-auto">
            <Button
              type="submit"
              variant="ghost"
              size="icon"
              aria-label="Sair"
              className="text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="size-4" />
            </Button>
          </form>
        </header>

        <main className="min-w-0 flex-1 p-4 lg:p-8">{children}</main>
      </div>

      <Onboarding
        passos={montarOnboarding(usuario.papel)}
        pendente={!usuario.onboardingConcluidoEm && !usuario.onboardingPuladoEm}
      />
    </div>
  )
}
