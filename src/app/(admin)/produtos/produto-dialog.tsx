"use client"

import { useState } from "react"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { InputNumero } from "@/components/ui/input-numero"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { ModeloSelect } from "@/components/modelo-select"
import { UploadArquivo } from "@/components/upload-arquivo"
import { useEnvio } from "@/components/use-envio"
import { TAMANHOS } from "@/lib/constantes"
import {
  CATEGORIAS_DE_CADASTRO,
  categoria as infoCategoria,
} from "@/lib/produto"
import { cn } from "@/lib/utils"
import { criarProduto } from "@/server/produtos"

type VariacaoForm = { cor: string; tamanho: string; quantidade: number }

type Props = {
  modelos: { id: string; nome: string }[]
  uploadDisponivel: boolean
}

export function ProdutoDialog({
  trigger,
  ...props
}: Props & { trigger: React.ReactElement }) {
  // Formulário novo a cada abertura, mesmo reabrindo antes de terminar de fechar.
  const [abertura, setAbertura] = useState(0)
  const [open, setOpen] = useState(false)

  return (
    <Dialog
      open={open}
      onOpenChange={(abrir) => {
        if (abrir) setAbertura((n) => n + 1)
        setOpen(abrir)
      }}
      disablePointerDismissal
    >
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo produto</DialogTitle>
          <DialogDescription>
            A categoria define os campos. A quantidade informada aqui já entra
            no estoque, como estoque inicial.
          </DialogDescription>
        </DialogHeader>
        <ProdutoForm key={abertura} {...props} aoFechar={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ProdutoForm({
  modelos,
  uploadDisponivel,
  aoFechar,
}: Props & { aoFechar: () => void }) {
  const { onSubmit, pending, erro } = useEnvio(criarProduto, aoFechar)

  const [cat, setCat] = useState<string>("VESTUARIO")
  const [variacoes, setVariacoes] = useState<VariacaoForm[]>([
    { cor: "", tamanho: "", quantidade: 0 },
  ])
  // Categorias sem variação usam um único par cor/quantidade
  const [corSimples, setCorSimples] = useState("")
  const [qtdSimples, setQtdSimples] = useState(0)

  const usaVariacoes = infoCategoria(cat)?.usaVariacoes ?? false

  // O que vai para o servidor como lista de variações
  const payloadVariacoes: VariacaoForm[] = usaVariacoes
    ? variacoes
    : [{ cor: corSimples, tamanho: "", quantidade: qtdSimples }]

  function atualizar(index: number, patch: Partial<VariacaoForm>) {
    setVariacoes((prev) =>
      prev.map((v, i) => (i === index ? { ...v, ...patch } : v))
    )
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <input type="hidden" name="categoria" value={cat} />
      <input
        type="hidden"
        name="variacoes"
        value={JSON.stringify(payloadVariacoes)}
      />

      {/* Categoria */}
      <div className="space-y-2">
        <Label>Categoria *</Label>
        <div className="grid grid-cols-2 gap-2">
          {CATEGORIAS_DE_CADASTRO.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={cat === c.value}
              onClick={() => setCat(c.value)}
              className={cn(
                "min-w-0 rounded-xl border p-3 text-left break-words transition-colors",
                cat === c.value
                  ? "border-neutral-900 bg-neutral-900 text-white"
                  : "border-linha hover:bg-superficie-2"
              )}
            >
              <span className="block text-sm font-semibold">{c.label}</span>
              <span
                className={cn(
                  "mt-0.5 block text-[11px] leading-tight",
                  cat === c.value ? "text-neutral-300" : "text-texto-tenue"
                )}
              >
                {c.descricao}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="p-nome">Nome do produto *</Label>
          <Input
            id="p-nome"
            name="nome"
            placeholder='Ex: "Camiseta Conferência 2026"'
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="p-modelo">Modelo *</Label>
          <ModeloSelect
            id="p-modelo"
            modelos={modelos}
            uploadDisponivel={uploadDisponivel}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="p-preco">Preço no cartão e Pix *</Label>
          <Input
            id="p-preco"
            name="precoVenda"
            inputMode="decimal"
            placeholder="R$ 0,00"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-dinheiro">Preço no dinheiro</Label>
          <Input
            id="p-dinheiro"
            name="precoDinheiro"
            inputMode="decimal"
            placeholder="Vazio: igual ao do cartão"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="p-custo">Custo de referência</Label>
          <Input
            id="p-custo"
            name="custoReferencia"
            inputMode="decimal"
            placeholder="R$ 0,00"
          />
        </div>
      </div>

      {/* Vestuário: várias cores/tamanhos/quantidades */}
      {usaVariacoes ? (
        <div className="space-y-3">
          <div>
            <Label>Cores, tamanhos e quantidades *</Label>
            <p className="mt-0.5 text-xs text-texto-tenue">
              Cadastre todas as combinações de uma vez — cada linha vira uma
              variação com seu próprio estoque. Cor que já existe mantém a
              grafia cadastrada.
            </p>
          </div>
          {variacoes.map((v, index) => (
            <div key={index} className="flex items-end gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                {index === 0 && (
                  <span className="text-xs text-texto-tenue">Cor</span>
                )}
                <Input
                  value={v.cor}
                  onChange={(e) => atualizar(index, { cor: e.target.value })}
                  placeholder="Bordô"
                  aria-label={`Cor da variação ${index + 1}`}
                />
              </div>
              <div className="w-24 space-y-1 sm:w-28">
                {index === 0 && (
                  <span className="text-xs text-texto-tenue">Tamanho</span>
                )}
                <NativeSelect
                  value={v.tamanho}
                  onChange={(e) =>
                    atualizar(index, { tamanho: e.target.value })
                  }
                  aria-label={`Tamanho da variação ${index + 1}`}
                  required
                >
                  <option value="" disabled>
                    Escolha
                  </option>
                  {TAMANHOS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="w-16 space-y-1 sm:w-24">
                {index === 0 && (
                  <span className="text-xs text-texto-tenue">Qtd.</span>
                )}
                <InputNumero
                  min={0}
                  valor={v.quantidade}
                  aoMudar={(n) => atualizar(index, { quantidade: n })}
                  aria-label={`Quantidade da variação ${index + 1}`}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover variação ${index + 1}`}
                disabled={variacoes.length === 1}
                onClick={() =>
                  setVariacoes((prev) => prev.filter((_, i) => i !== index))
                }
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setVariacoes((prev) => [
                ...prev,
                {
                  cor: prev[prev.length - 1]?.cor ?? "",
                  tamanho: "",
                  quantidade: 0,
                },
              ])
            }
          >
            <Plus className="size-4" /> Adicionar cor/tamanho
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="p-cor">Cor</Label>
            <Input
              id="p-cor"
              value={corSimples}
              onChange={(e) => setCorSimples(e.target.value)}
              placeholder="opcional"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-qtd">Quantidade *</Label>
            <InputNumero
              id="p-qtd"
              min={0}
              valor={qtdSimples}
              aoMudar={setQtdSimples}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="p-descricao">Descrição</Label>
        <Textarea id="p-descricao" name="descricao" rows={2} />
      </div>

      <UploadArquivo
        pasta="produtos"
        rotulo="Imagem do produto (PNG, JPEG ou PDF)"
        campoUrl="imagemUrl"
        campoNome="imagemNome"
        campoTipo="imagemTipo"
        disponivel={uploadDisponivel}
      />
      <p className="-mt-1 text-xs text-texto-tenue">
        Sem imagem própria, o card usa a arte do modelo.
      </p>

      {erro && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {erro}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Cadastrar produto
        </Button>
      </div>
    </form>
  )
}
