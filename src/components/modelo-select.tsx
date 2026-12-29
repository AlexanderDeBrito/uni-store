"use client"

import { useState } from "react"
import { Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect } from "@/components/ui/native-select"
import { UploadArquivo } from "@/components/upload-arquivo"

/**
 * Escolhe um modelo (`modeloId`) ou descreve um novo ali mesmo (`modeloNovo` +
 * arte opcional). Nada é gravado aqui: o modelo novo só nasce quando o produto
 * é salvo, então cancelar não deixa modelo solto.
 */
export function ModeloSelect({
  id,
  modelos,
  uploadDisponivel,
}: {
  id: string
  modelos: { id: string; nome: string }[]
  uploadDisponivel: boolean
}) {
  const [novo, setNovo] = useState(false)

  if (novo) {
    return (
      <div className="space-y-3 rounded-xl border border-linha border-dashed p-3">
        <Input
          id={id}
          name="modeloNovo"
          autoFocus
          required
          placeholder="Nome do novo modelo"
        />
        <UploadArquivo
          pasta="modelos"
          rotulo="Arte do modelo"
          campoUrl="modeloArteUrl"
          campoNome="modeloArteNome"
          campoTipo="modeloArteTipo"
          disponivel={uploadDisponivel}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-texto-fraco">
            Criado junto com o produto, ao salvar.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setNovo(false)}
          >
            <X className="size-4" /> Usar um da lista
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <NativeSelect id={id} name="modeloId" defaultValue="" required>
          <option value="">Selecione o modelo</option>
          {modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nome}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Cadastrar novo modelo"
        title="Cadastrar novo modelo"
        onClick={() => setNovo(true)}
      >
        <Plus className="size-4" />
      </Button>
    </div>
  )
}
