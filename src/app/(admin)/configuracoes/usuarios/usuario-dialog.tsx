"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
import type { PapelUsuario } from "@prisma/client"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Switch } from "@/components/ui/switch"
import { PAPEIS } from "@/lib/constantes"
import {
  criarUsuario,
  editarUsuario,
  type ResultadoComSenha,
} from "@/server/usuarios"
import {
  SenhaProvisoriaDialog,
  type SenhaGerada,
} from "./senha-provisoria-dialog"

export type UsuarioDaLista = {
  id: string
  nome: string
  email: string
  papel: PapelUsuario
  ativo: boolean
}

export function UsuarioDialog({
  usuario,
  trigger,
}: {
  usuario?: UsuarioDaLista
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)
  const [erro, setErro] = useState<string>()
  const [gerada, setGerada] = useState<SenhaGerada | null>(null)
  const [pending, startTransition] = useTransition()

  function mudarAberto(aberto: boolean) {
    setErro(undefined)
    setOpen(aberto)
  }

  // onSubmit, e não `action`: com erro, o que foi digitado continua nos campos.
  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const dados = {
      nome: String(form.get("nome")),
      email: String(form.get("email")),
      papel: form.get("papel") as PapelUsuario, // o servidor confere
      ativo: form.get("ativo") === "on",
    }
    startTransition(async () => {
      const res: ResultadoComSenha = usuario
        ? await editarUsuario({ ...dados, id: usuario.id })
        : await criarUsuario(dados)
      if (!res.ok) {
        setErro(res.message)
        return
      }
      toast.success(res.message)
      mudarAberto(false)
      if (res.senhaProvisoria) {
        setGerada({ nome: dados.nome, senha: res.senhaProvisoria })
      }
    })
  }

  return (
    <>
      <Dialog open={open} onOpenChange={mudarAberto}>
        <DialogTrigger render={trigger} />
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {usuario ? "Editar usuário" : "Novo usuário"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={enviar} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="usuario-nome">Nome completo *</Label>
              <Input
                id="usuario-nome"
                name="nome"
                defaultValue={usuario?.nome}
                maxLength={120}
                autoComplete="off"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="usuario-email">E-mail ou usuário *</Label>
              <Input
                id="usuario-email"
                name="email"
                defaultValue={usuario?.email}
                maxLength={120}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-describedby="usuario-email-dica"
                required
              />
              <p id="usuario-email-dica" className="text-xs text-texto-tenue">
                É o que a pessoa digita para entrar.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="usuario-papel">Papel *</Label>
              <NativeSelect
                id="usuario-papel"
                name="papel"
                defaultValue={usuario?.papel ?? "OPERADOR"}
                required
              >
                {Object.entries(PAPEIS).map(([valor, rotulo]) => (
                  <option key={valor} value={valor}>
                    {rotulo}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex items-center gap-3">
              <Switch
                id="usuario-ativo"
                name="ativo"
                defaultChecked={usuario?.ativo ?? true}
              />
              <Label htmlFor="usuario-ativo">
                {usuario
                  ? "Ativo (desligar tira a pessoa do sistema na hora)"
                  : "Ativo (já pode entrar no sistema)"}
              </Label>
            </div>
            {erro && (
              <p role="alert" className="text-sm font-medium text-destructive">
                {erro}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => mudarAberto(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" />}
                Salvar
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <SenhaProvisoriaDialog gerada={gerada} onFechar={() => setGerada(null)} />
    </>
  )
}
