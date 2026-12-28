import { exigir } from "@/lib/auth"
import { PageHeader } from "@/components/layout/page-header"
import { SenhaForm } from "@/components/senha-form"
import { alterarMinhaSenha } from "@/server/minha-senha"

export const metadata = { title: "Minha senha — UNI STORE" }

export default async function MinhaSenhaPage() {
  await exigir("dashboard.ver")

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Minha conta"
        titulo="Minha senha"
        subtitulo="Ao trocar, você sai de todos os aparelhos e entra de novo com a senha nova"
      />
      <div className="card-surface max-w-md p-6">
        <SenhaForm salvar={alterarMinhaSenha} pedirAtual />
      </div>
    </div>
  )
}
