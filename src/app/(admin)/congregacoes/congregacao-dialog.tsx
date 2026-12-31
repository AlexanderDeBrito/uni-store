"use client"

import { useState } from "react"
import { FormularioDialogo } from "@/components/formulario-dialogo"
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
import { salvarCongregacao } from "@/server/congregacoes"

type Congregacao = {
  id: string
  nome: string
  lider: string
  ativo: boolean
  setorId: string
}

export function CongregacaoDialog({
  setores,
  congregacao,
  trigger,
}: {
  setores: { id: string; nome: string; ativo: boolean }[]
  congregacao?: Congregacao
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {congregacao ? "Editar congregação" : "Nova congregação"}
          </DialogTitle>
        </DialogHeader>
        <FormularioDialogo
          acao={salvarCongregacao}
          aoFechar={() => setOpen(false)}
        >
          {congregacao && (
            <input type="hidden" name="id" value={congregacao.id} />
          )}
          <div className="space-y-2">
            <Label htmlFor="cong-setor">Setor *</Label>
            <NativeSelect
              id="cong-setor"
              name="setorId"
              defaultValue={congregacao?.setorId ?? ""}
              required
            >
              <option value="" disabled>
                Selecione o setor
              </option>
              {setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                  {!s.ativo ? " (inativo)" : ""}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cong-nome">Nome da congregação *</Label>
            <Input
              id="cong-nome"
              name="nome"
              defaultValue={congregacao?.nome}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cong-lider">Nome do Líder de Jovens</Label>
            <Input
              id="cong-lider"
              name="lider"
              defaultValue={congregacao?.lider}
              required
            />
          </div>
          <div className="flex items-center gap-3">
            <Switch
              id="cong-ativo"
              name="ativo"
              defaultChecked={congregacao?.ativo ?? true}
            />
            <Label htmlFor="cong-ativo">Ativa (aparece nos formulários)</Label>
          </div>
        </FormularioDialogo>
      </DialogContent>
    </Dialog>
  )
}
