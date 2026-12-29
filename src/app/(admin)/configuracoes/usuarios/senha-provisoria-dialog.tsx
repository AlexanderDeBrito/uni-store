"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

export type SenhaGerada = { nome: string; senha: string }

/**
 * Única vez em que a senha provisória aparece. Só fecha pelo botão: Esc ou um
 * clique fora perderiam a senha sem volta.
 */
export function SenhaProvisoriaDialog({
  gerada,
  onFechar,
}: {
  gerada: SenhaGerada | null
  onFechar: () => void
}) {
  return (
    <AlertDialog open={gerada !== null}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md">
        {gerada && <Conteudo {...gerada} onFechar={onFechar} />}
      </AlertDialogContent>
    </AlertDialog>
  )
}

function Conteudo({
  nome,
  senha,
  onFechar,
}: SenhaGerada & { onFechar: () => void }) {
  const [copiado, setCopiado] = useState(false)

  async function copiar() {
    try {
      await navigator.clipboard.writeText(senha)
    } catch {
      // Sem acesso à área de transferência: a senha continua na tela.
      toast.error("Não foi possível copiar. Selecione a senha e copie à mão.")
      return
    }
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Senha provisória</AlertDialogTitle>
        <AlertDialogDescription>
          Entregue esta senha a {nome}. Ela não será exibida de novo. No primeiro
          acesso, o sistema pede uma senha nova.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="flex items-center gap-2 rounded-lg bg-muted p-3">
        <code className="min-w-0 flex-1 font-mono text-base break-all select-all">
          {senha}
        </code>
        <Button type="button" variant="outline" size="sm" onClick={copiar}>
          {copiado ? <Check /> : <Copy />}
          <span aria-live="polite">{copiado ? "Copiado!" : "Copiar"}</span>
        </Button>
      </div>
      <AlertDialogFooter>
        <Button type="button" onClick={onFechar}>
          Já guardei a senha
        </Button>
      </AlertDialogFooter>
    </>
  )
}
