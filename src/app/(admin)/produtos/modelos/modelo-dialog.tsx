"use client"

import { useState } from "react"
import { UploadArquivo } from "@/components/upload-arquivo"
import { FormularioDialogo } from "@/components/formulario-dialogo"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { salvarModelo } from "@/server/modelos"

type Modelo = {
  id: string
  nome: string
  descricao: string | null
  arquivoNome: string | null
  ativo: boolean
}

export function ModeloDialog({
  modelo,
  trigger,
  uploadDisponivel,
}: {
  modelo?: Modelo
  trigger: React.ReactElement
  uploadDisponivel: boolean
}) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{modelo ? "Editar modelo" : "Novo modelo"}</DialogTitle>
          <DialogDescription>
            O modelo é reutilizado em produtos e pedidos — cadastre uma vez e
            selecione sempre.
          </DialogDescription>
        </DialogHeader>
        <FormularioDialogo
          acao={salvarModelo}
          aoFechar={() => setOpen(false)}
        >
          {modelo && <input type="hidden" name="id" value={modelo.id} />}
          <div className="space-y-2">
            <Label htmlFor="mod-nome">Nome do modelo *</Label>
            <Input
              id="mod-nome"
              name="nome"
              defaultValue={modelo?.nome}
              placeholder='Ex: "Camiseta Conferência 2026"'
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="mod-descricao">Descrição</Label>
            <Textarea
              id="mod-descricao"
              name="descricao"
              rows={2}
              defaultValue={modelo?.descricao ?? ""}
            />
          </div>
          <UploadArquivo
            pasta="modelos"
            rotulo="Arte do modelo (PNG, JPEG ou PDF)"
            campoUrl="arquivoUrl"
            campoNome="arquivoNome"
            campoTipo="arquivoTipo"
            disponivel={uploadDisponivel}
            arquivoAtual={modelo?.arquivoNome}
          />
          <div className="flex items-center gap-3">
            <Switch
              id="mod-ativo"
              name="ativo"
              defaultChecked={modelo?.ativo ?? true}
            />
            <Label htmlFor="mod-ativo">Ativo</Label>
          </div>
        </FormularioDialogo>
      </DialogContent>
    </Dialog>
  )
}
