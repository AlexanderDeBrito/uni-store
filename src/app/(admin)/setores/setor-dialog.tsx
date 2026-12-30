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
import { Switch } from "@/components/ui/switch"
import { salvarSetor } from "@/server/setores"

type Setor = {
  id: string
  nome: string
  regiao: string | null
  ativo: boolean
}

export function SetorDialog({
  setor,
  trigger,
}: {
  setor?: Setor
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{setor ? "Editar setor" : "Novo setor"}</DialogTitle>
        </DialogHeader>
        <FormularioDialogo
          acao={salvarSetor}
          aoFechar={() => setOpen(false)}
        >
          {setor && <input type="hidden" name="id" value={setor.id} />}
          <div className="space-y-2">
            <Label htmlFor="setor-nome">Nome do setor *</Label>
            <Input
              id="setor-nome"
              name="nome"
              defaultValue={setor?.nome}
              placeholder='Ex: "Setor Centro"'
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="setor-regiao">Região</Label>
            <Input
              id="setor-regiao"
              name="regiao"
              defaultValue={setor?.regiao ?? ""}
              placeholder="Agrupador opcional"
            />
          </div>
          <div className="flex items-center gap-3">
            <Switch
              id="setor-ativo"
              name="ativo"
              defaultChecked={setor?.ativo ?? true}
            />
            <Label htmlFor="setor-ativo">Ativo (aparece nos formulários)</Label>
          </div>
        </FormularioDialogo>
      </DialogContent>
    </Dialog>
  )
}
