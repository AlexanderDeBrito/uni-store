"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Loader2, PackageCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { Textarea } from "@/components/ui/textarea"
import { gerarChaveIdempotencia } from "@/lib/chave-idempotencia"
import { calcularSobra } from "@/lib/pedidos"
import type { PedidoDaTela } from "@/lib/pedidos-consulta"
import { confirmarRecebimento } from "@/server/pedidos-producao"

type PedidoContado = Pick<PedidoDaTela, "id" | "identificacao" | "itens"> & {
  /** Quantos recebimentos já havia quando a tela foi montada. */
  recebimentos: number
}

type Contagem = { boa: number; avariada: number; motivoAvaria: string }
const NADA: Contagem = { boa: 0, avariada: 0, motivoAvaria: "" }

export function RecebimentoDialog({
  pedido,
  trigger,
}: {
  pedido: PedidoContado
  trigger: React.ReactElement
}) {
  // Formulário novo a cada abertura, mesmo reabrindo antes de terminar de fechar.
  const [abertura, setAbertura] = useState(0)
  const [open, setOpen] = useState(false)

  return (
    // Clique fora não fecha: perderia a contagem pela metade.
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
          <DialogTitle className="flex items-center gap-2 pr-8">
            <PackageCheck className="size-5 shrink-0" /> Contar recebimento
          </DialogTitle>
          <DialogDescription>
            {pedido.identificacao} — informe só o que chegou agora. As peças boas
            entram no estoque; as avariadas ficam registradas fora dele.
          </DialogDescription>
        </DialogHeader>
        <ContagemForm key={abertura} pedido={pedido} aoFechar={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ContagemForm({
  pedido,
  aoFechar,
}: {
  pedido: PedidoContado
  aoFechar: () => void
}) {
  // Uma por contagem aberta: repetir o envio não lança duas vezes.
  const [chaveIdempotencia] = useState(gerarChaveIdempotencia)
  // O que a tela mostrava ao abrir; o servidor recusa se já mudou.
  const [recebimentosVistos] = useState(pedido.recebimentos)
  const [contagens, setContagens] = useState<Record<string, Contagem>>({})
  const [observacao, setObservacao] = useState("")
  const [sobraConfirmada, setSobraConfirmada] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const linhas = pedido.itens.map((item) => {
    const agora = contagens[item.id] ?? NADA
    return {
      ...item,
      agora,
      faltava: Math.max(0, item.pedida - item.recebida),
      falta: Math.max(0, item.pedida - item.recebida - agora.boa),
      sobra: calcularSobra({
        pedida: item.pedida,
        jaRecebida: item.recebida,
        boa: agora.boa,
      }),
    }
  })
  const somar = (valores: number[]) => valores.reduce((a, b) => a + b, 0)
  const boas = somar(linhas.map((l) => l.agora.boa))
  const avariadas = somar(linhas.map((l) => l.agora.avariada))
  const falta = somar(linhas.map((l) => l.falta))
  const sobra = somar(linhas.map((l) => l.sobra))

  function contar(id: string, mudanca: Partial<Contagem>) {
    setErro(null)
    // Mudou a quantidade: a sobra confirmada antes pode não ser mais a mesma.
    if (mudanca.boa !== undefined) setSobraConfirmada(false)
    setContagens((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? NADA), ...mudanca },
    }))
  }

  function preencherOQueFalta() {
    setErro(null)
    setSobraConfirmada(false)
    setContagens((prev) =>
      Object.fromEntries(
        linhas.map((l) => [l.id, { ...(prev[l.id] ?? NADA), boa: l.faltava }])
      )
    )
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    if (boas + avariadas === 0) {
      setErro("Informe a quantidade de pelo menos um item.")
      return
    }
    startTransition(async () => {
      try {
        const res = await confirmarRecebimento({
          pedidoId: pedido.id,
          chaveIdempotencia,
          recebimentosVistos,
          observacao: observacao || undefined,
          confirmarSobra: sobraConfirmada,
          itens: linhas.map((l) => ({
            itemId: l.id,
            boa: l.agora.boa,
            avariada: l.agora.avariada,
            motivoAvaria: l.agora.motivoAvaria || undefined,
          })),
        })
        if (res.ok) {
          toast.success(res.message)
          aoFechar()
        } else {
          setErro(res.message ?? "Não foi possível registrar.")
        }
      } catch {
        setErro(
          "Sem resposta do sistema. Pode enviar de novo: o mesmo recebimento não entra duas vezes."
        )
      }
    })
  }

  return (
    <form onSubmit={enviar} className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={preencherOQueFalta}
        >
          Chegou tudo o que falta
        </Button>
      </div>

      <ul className="space-y-3">
        {linhas.map((l) => (
          <li
            key={l.id}
            className={`rounded-xl border p-3 ${
              l.sobra > 0 ? "border-destructive/50" : "border-linha"
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 text-sm font-medium text-texto-forte">
                {l.descricao}
              </p>
              <p
                className={`text-xs font-semibold ${
                  l.sobra > 0 || (l.falta > 0 && l.agora.boa > 0)
                    ? "text-destructive"
                    : "text-texto-fraco"
                }`}
              >
                {l.sobra > 0
                  ? `Sobra ${l.sobra}`
                  : l.falta > 0
                    ? `Falta ${l.falta}`
                    : "Completo"}
              </p>
            </div>
            <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:grid-cols-4">
              <Numero rotulo="Pedido" valor={l.pedida} />
              <Numero rotulo="Já recebido" valor={l.recebida} />
              <div className="space-y-1">
                <Label htmlFor={`boa-${l.id}`} className="text-xs">
                  Boas agora
                </Label>
                <InputNumero
                  id={`boa-${l.id}`}
                  valor={l.agora.boa}
                  aoMudar={(boa) => contar(l.id, { boa })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`avariada-${l.id}`} className="text-xs">
                  Avariadas agora
                </Label>
                <InputNumero
                  id={`avariada-${l.id}`}
                  valor={l.agora.avariada}
                  aoMudar={(avariada) => contar(l.id, { avariada })}
                />
              </div>
            </div>
            {l.agora.avariada > 0 && (
              <div className="mt-3 space-y-1">
                <Label htmlFor={`motivo-${l.id}`} className="text-xs">
                  Motivo da avaria *
                </Label>
                <Input
                  id={`motivo-${l.id}`}
                  value={l.agora.motivoAvaria}
                  onChange={(e) => contar(l.id, { motivoAvaria: e.target.value })}
                  placeholder='Ex: "Estampa manchada"'
                  maxLength={200}
                  required
                />
              </div>
            )}
          </li>
        ))}
      </ul>

      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted px-4 py-3 text-sm sm:grid-cols-4">
        <Total rotulo="Entram no estoque" valor={boas} />
        <Total rotulo="Avariadas" valor={avariadas} />
        <Total rotulo="Ainda falta" valor={falta} />
        <Total rotulo="Sobra" valor={sobra} />
      </dl>

      {sobra > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl bg-destructive/5 p-3">
          <Checkbox
            id="confirmar-sobra"
            checked={sobraConfirmada}
            onCheckedChange={(v) => setSobraConfirmada(v === true)}
            className="mt-0.5"
          />
          <Label htmlFor="confirmar-sobra" className="leading-snug">
            Confirmo: {sobra === 1 ? "chegou 1 peça" : `chegaram ${sobra} peças`}{" "}
            a mais do que o pedido, e{" "}
            {sobra === 1 ? "ela entra" : "elas entram"} no estoque.
          </Label>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="rec-obs">Observação</Label>
        <Textarea
          id="rec-obs"
          rows={2}
          maxLength={500}
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />
      </div>

      {erro && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {erro}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || (sobra > 0 && !sobraConfirmada)}>
          {pending && <Loader2 className="animate-spin" />}
          Registrar recebimento
        </Button>
      </div>
    </form>
  )
}

function Numero({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-texto-fraco">{rotulo}</p>
      <p className="flex h-8 items-center text-sm font-semibold tabular-nums">
        {valor}
      </p>
    </div>
  )
}

function Total({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div>
      <dt className="text-xs text-texto-fraco">{rotulo}</dt>
      <dd className="font-bold text-texto-forte tabular-nums">{valor}</dd>
    </div>
  )
}
