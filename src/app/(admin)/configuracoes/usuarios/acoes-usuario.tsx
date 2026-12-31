"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import {
  History,
  KeyRound,
  Loader2,
  MoreHorizontal,
  UserCheck,
  UserX,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  buscarHistorico,
  reativarAcesso,
  redefinirSenha,
  revogarAcesso,
  type RegistroHistorico,
  type ResultadoComSenha,
} from "@/server/usuarios"
import { HistoricoDialog } from "./historico-dialog"
import {
  SenhaProvisoriaDialog,
  type SenhaGerada,
} from "./senha-provisoria-dialog"
import { UsuarioDialog, type UsuarioDaLista } from "./usuario-dialog"

type Confirmacao = {
  titulo: string
  descricao: string
  botao: string
  destrutiva?: boolean
  executar: (id: string) => Promise<ResultadoComSenha>
}

const REVOGAR: Confirmacao = {
  titulo: "Revogar acesso?",
  descricao:
    "A pessoa sai do sistema na hora e não consegue mais entrar. Todo o histórico dela (vendas, movimentações e registros) é mantido, e o acesso pode ser reativado depois.",
  botao: "Revogar acesso",
  destrutiva: true,
  executar: revogarAcesso,
}
const REATIVAR: Confirmacao = {
  titulo: "Reativar acesso?",
  descricao: "A pessoa volta a entrar com o mesmo login, senha e papel de antes.",
  botao: "Reativar",
  executar: reativarAcesso,
}
const REDEFINIR: Confirmacao = {
  titulo: "Redefinir senha?",
  descricao:
    "A senha atual deixa de valer e a pessoa sai do sistema na hora. Você recebe uma senha provisória para entregar a ela.",
  botao: "Redefinir senha",
  executar: redefinirSenha,
}

export function AcoesUsuario({
  usuario,
  ehVoce,
}: {
  usuario: UsuarioDaLista
  ehVoce: boolean
}) {
  // A confirmação fica guardada ao fechar, para o texto não sumir na animação.
  const [confirmacao, setConfirmacao] = useState<Confirmacao>(REVOGAR)
  const [confirmando, setConfirmando] = useState(false)
  const [historico, setHistorico] = useState(false)
  const [registros, setRegistros] = useState<RegistroHistorico[] | null>(null)
  const [gerada, setGerada] = useState<SenhaGerada | null>(null)
  const [pending, startTransition] = useTransition()

  function pedir(qual: Confirmacao) {
    setConfirmacao(qual)
    setConfirmando(true)
  }

  async function abrirHistorico() {
    setRegistros(null)
    setHistorico(true)
    const res = await buscarHistorico(usuario.id)
    if (res.ok) {
      setRegistros(res.registros)
    } else {
      toast.error(res.message)
      setHistorico(false)
    }
  }

  function confirmar() {
    startTransition(async () => {
      const res = await confirmacao.executar(usuario.id)
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      toast.success(res.message)
      setConfirmando(false)
      if (res.senhaProvisoria) {
        setGerada({ nome: usuario.nome, senha: res.senhaProvisoria })
      }
    })
  }

  return (
    <div className="flex items-center justify-end gap-1">
      <UsuarioDialog
        usuario={usuario}
        trigger={
          <Button variant="ghost" size="sm">
            Editar
          </Button>
        }
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Mais ações para ${usuario.nome}`}
            />
          }
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={abrirHistorico}>
            <History /> Histórico
          </DropdownMenuItem>
          {/* A própria senha se troca em "Minha senha"; o próprio acesso, não. */}
          {!ehVoce && (
            <DropdownMenuItem onClick={() => pedir(REDEFINIR)}>
              <KeyRound /> Redefinir senha
            </DropdownMenuItem>
          )}
          {!ehVoce &&
            (usuario.ativo ? (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => pedir(REVOGAR)}
              >
                <UserX /> Revogar acesso
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => pedir(REATIVAR)}>
                <UserCheck /> Reativar
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmacao.titulo}</AlertDialogTitle>
            <AlertDialogDescription>
              <strong className="font-medium text-foreground">
                {usuario.nome}
              </strong>
              : {confirmacao.descricao}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              variant={confirmacao.destrutiva ? "destructive" : "default"}
              onClick={confirmar}
              disabled={pending}
            >
              {pending && <Loader2 className="animate-spin" />}
              {confirmacao.botao}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <HistoricoDialog
        nome={usuario.nome}
        open={historico}
        onOpenChange={setHistorico}
        registros={registros}
      />
      <SenhaProvisoriaDialog gerada={gerada} onFechar={() => setGerada(null)} />
    </div>
  )
}
