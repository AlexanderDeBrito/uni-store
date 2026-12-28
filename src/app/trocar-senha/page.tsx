import { exigirTrocaPendente } from "@/lib/auth"
import { logout } from "@/app/(admin)/actions"
import { PageHeader } from "@/components/layout/page-header"
import { SenhaForm } from "@/components/senha-form"
import { Button } from "@/components/ui/button"
import { trocarSenhaProvisoria } from "@/server/minha-senha"

export const metadata = { title: "Trocar senha — UNI STORE" }

// Fora de (admin): o layout de lá manda para cá quem está com troca pendente.
export default async function TrocarSenhaPage() {
  const { nome } = await exigirTrocaPendente()

  return (
    <main className="flex min-h-screen items-center justify-center bg-fundo-app p-4">
      <div className="card-surface w-full max-w-md p-6">
        <PageHeader
          eyebrow="UNI STORE"
          titulo="Crie a sua senha"
          subtitulo={`${nome}, a senha que você usou é provisória. Escolha uma só sua para continuar.`}
        />
        <SenhaForm salvar={trocarSenhaProvisoria} />
        <form action={logout} className="mt-4 border-t border-linha-suave pt-4">
          <Button type="submit" variant="ghost" size="sm">
            Sair
          </Button>
        </form>
      </div>
    </main>
  )
}
