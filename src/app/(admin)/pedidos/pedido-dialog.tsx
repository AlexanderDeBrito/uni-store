"use client"

import { useState } from "react"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { CampoData } from "@/components/campo-data"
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
import { UploadArquivo } from "@/components/upload-arquivo"
import { useEnvio } from "@/components/use-envio"
import { TAMANHOS } from "@/lib/constantes"
import { diaDeHoje } from "@/lib/data"
import { formatarBRL, parseBRL } from "@/lib/money"
import { criarPedido } from "@/server/pedidos-producao"

type Item = {
  modeloId: string
  cor: string
  tamanho: string
  quantidadePedida: number
  /** Como digitado; vazio = preço por peça do pedido. */
  precoUnitario: string
}

type Opcao = { id: string; nome: string }

type Props = {
  modelos: Opcao[]
  eventos: Opcao[]
  uploadDisponivel: boolean
}

export function PedidoDialog({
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Novo pedido de produção</DialogTitle>
          <DialogDescription>
            Registre a encomenda à fábrica. As peças entram no estoque quando o
            recebimento for contado.
          </DialogDescription>
        </DialogHeader>
        <PedidoForm key={abertura} {...props} aoFechar={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PedidoForm({
  modelos,
  eventos,
  uploadDisponivel,
  aoFechar,
}: Props & { aoFechar: () => void }) {
  const { onSubmit, pending, erro } = useEnvio(criarPedido, aoFechar)

  const [precoPorPeca, setPrecoPorPeca] = useState("")
  const [itens, setItens] = useState<Item[]>([
    {
      modeloId: modelos.length === 1 ? modelos[0].id : "",
      cor: "",
      tamanho: "",
      quantidadePedida: 1,
      precoUnitario: "",
    },
  ])

  const totalPecas = itens.reduce((acc, i) => acc + i.quantidadePedida, 0)
  const valorTotal = itens.reduce(
    (acc, i) =>
      acc +
      (parseBRL(i.precoUnitario.trim() || precoPorPeca) ?? 0) *
        i.quantidadePedida,
    0
  )

  function atualizar(index: number, patch: Partial<Item>) {
    setItens((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    )
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <input type="hidden" name="itens" value={JSON.stringify(itens)} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="ped-id">Identificação do pedido *</Label>
          <Input
            id="ped-id"
            name="identificacao"
            placeholder='Ex: "Lote Conferência 2026"'
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ped-fornecedor">Fornecedor</Label>
          <Input
            id="ped-fornecedor"
            name="fornecedor"
            placeholder="Fábrica que vai produzir"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ped-data">Data do pedido *</Label>
          <CampoData
            id="ped-data"
            name="dataPedido"
            defaultValue={diaDeHoje()}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ped-previsao">Previsão de recebimento *</Label>
          <CampoData
            id="ped-previsao"
            name="dataPrevisaoEntrega"
            required
          />
        </div>
        {eventos.length > 0 && (
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="ped-evento">Evento vinculado</Label>
            <NativeSelect id="ped-evento" name="eventoId" defaultValue="">
              <option value="">Nenhum</option>
              {eventos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>

      {/* Itens */}
      <div className="space-y-3">
        <Label>Itens do pedido *</Label>
        {itens.map((item, index) => (
          <div
            key={index}
            className="grid grid-cols-2 items-end gap-2 rounded-xl border border-linha p-3 sm:grid-cols-[minmax(0,1fr)_7rem_6rem_5rem_7rem_auto] sm:rounded-none sm:border-0 sm:p-0"
          >
            <div className="col-span-2 space-y-1 sm:col-span-1">
              <span className="text-xs text-texto-tenue">Modelo</span>
              <NativeSelect
                value={item.modeloId}
                onChange={(e) =>
                  atualizar(index, { modeloId: e.target.value })
                }
                aria-label={`Modelo do item ${index + 1}`}
                required
              >
                <option value="" disabled>
                  Selecione
                </option>
                {modelos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nome}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-texto-tenue">Cor</span>
              <Input
                value={item.cor}
                onChange={(e) => atualizar(index, { cor: e.target.value })}
                placeholder="Bordô"
                aria-label={`Cor do item ${index + 1}`}
                required
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs text-texto-tenue">Tam.</span>
              <NativeSelect
                value={item.tamanho}
                onChange={(e) =>
                  atualizar(index, { tamanho: e.target.value })
                }
                aria-label={`Tamanho do item ${index + 1}`}
                required
              >
                <option value="" disabled>
                  —
                </option>
                {TAMANHOS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <span className="text-xs text-texto-tenue">Qtd.</span>
              <InputNumero
                min={1}
                valor={item.quantidadePedida}
                aoMudar={(n) => atualizar(index, { quantidadePedida: n })}
                aria-label={`Quantidade do item ${index + 1}`}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs text-texto-tenue">Custo/peça</span>
              <Input
                value={item.precoUnitario}
                onChange={(e) =>
                  atualizar(index, { precoUnitario: e.target.value })
                }
                inputMode="decimal"
                placeholder={precoPorPeca || "padrão"}
                aria-label={`Custo por peça do item ${index + 1}`}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="col-span-2 justify-self-end sm:col-span-1"
              aria-label={`Remover item ${index + 1}`}
              disabled={itens.length === 1}
              onClick={() =>
                setItens((prev) => prev.filter((_, i) => i !== index))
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
            setItens((prev) => [
              ...prev,
              {
                modeloId: prev[prev.length - 1]?.modeloId ?? "",
                cor: prev[prev.length - 1]?.cor ?? "",
                tamanho: "",
                quantidadePedida: 1,
                precoUnitario: prev[prev.length - 1]?.precoUnitario ?? "",
              },
            ])
          }
        >
          <Plus className="size-4" /> Adicionar tamanho/item
        </Button>
      </div>

      {/* Valores */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="ped-preco">Preço por peça *</Label>
          <Input
            id="ped-preco"
            name="precoPorPeca"
            inputMode="decimal"
            placeholder="R$ 0,00"
            value={precoPorPeca}
            onChange={(e) => setPrecoPorPeca(e.target.value)}
            required
          />
          <p className="text-xs text-texto-tenue">
            Vale para os itens sem custo próprio.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ped-venda">Preço de venda sugerido</Label>
          <Input
            id="ped-venda"
            name="precoVendaSugerido"
            inputMode="decimal"
            placeholder="R$ 0,00"
          />
          <p className="text-xs text-texto-tenue">
            Usado ao criar produtos novos no recebimento.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-xl bg-neutral-950 p-4 text-white">
        <div>
          <p className="text-xs tracking-widest text-neutral-400 uppercase">
            Total de peças
          </p>
          <p className="text-xl font-bold">{totalPecas}</p>
        </div>
        <div className="text-right">
          <p className="text-xs tracking-widest text-neutral-400 uppercase">
            Valor total
          </p>
          <p className="text-2xl font-bold">{formatarBRL(valorTotal)}</p>
        </div>
      </div>

      <UploadArquivo
        pasta="pedidos"
        rotulo="Arte da peça (PNG, JPEG ou PDF)"
        campoUrl="arteUrl"
        campoNome="arteNome"
        campoTipo="arteTipo"
        disponivel={uploadDisponivel}
      />

      <div className="space-y-2">
        <Label htmlFor="ped-obs">Observações</Label>
        <Textarea id="ped-obs" name="observacoes" rows={2} />
      </div>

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
          Registrar pedido
        </Button>
      </div>
    </form>
  )
}
