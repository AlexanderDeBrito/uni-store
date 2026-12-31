import Link from "next/link"
import { ChevronRight, Compass, UserCog } from "lucide-react"
import { exigir } from "@/lib/auth"
import { formatarDiaDoInstante } from "@/lib/data"
import { REABRIR_ONBOARDING } from "@/lib/onboarding"
import { PageHeader } from "@/components/layout/page-header"

export const metadata = { title: "Configurações — UNI STORE" }

export default async function ConfiguracoesPage() {
  const usuario = await exigir("usuarios.gerenciar")
  const situacao = usuario.onboardingConcluidoEm
    ? `Concluído em ${formatarDiaDoInstante(usuario.onboardingConcluidoEm)}`
    : usuario.onboardingPuladoEm
      ? `Pulado em ${formatarDiaDoInstante(usuario.onboardingPuladoEm)}`
      : "Ainda não concluído"

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Administração"
        titulo="Configurações"
        subtitulo="Ajustes do sistema e da equipe"
      />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/configuracoes/usuarios"
          data-tour="card-usuarios"
          className="card-surface flex items-center gap-4 p-5 transition-colors hover:bg-superficie-2/60"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
            <UserCog className="size-5 text-texto-medio" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-texto-forte">
              Usuários e acessos
            </span>
            <span className="mt-0.5 block text-xs text-texto-tenue">
              Quem entra no sistema e o que cada pessoa pode fazer
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-texto-tenue" />
        </Link>
        <Link
          href={REABRIR_ONBOARDING}
          data-tour="card-onboarding"
          className="card-surface flex items-center gap-4 p-5 transition-colors hover:bg-superficie-2/60"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
            <Compass className="size-5 text-texto-medio" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-texto-forte">
              Onboarding
            </span>
            <span className="mt-0.5 block text-xs text-texto-tenue">
              Rever o passo a passo do sistema. {situacao}.
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-texto-tenue" />
        </Link>
      </div>
    </div>
  )
}
