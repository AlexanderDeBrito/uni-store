"use client"

import { useMemo, useState, useTransition } from "react"
import { toast } from "sonner"
import { Check, Loader2, Minus, Plus, ShoppingCart, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatarBRL, parseBRL } from "@/lib/money"
import { FORMAS_PAGAMENTO } from "@/lib/constantes"
import { precoNaForma, restanteNaForma, soEmDinheiro } from "@/lib/preco"
import {
  atenderSolicitacaoComVenda,
  encerrarSemVenda,
} from "@/server/solicitacoes"

export type ItemEntrega = {
  id: string
  descricao: string
  quantidade: number
  precoVenda: number
  precoDinheiro: number | null
}

type Forma = "CARTAO" | "PIX" | "DINHEIRO"

/**
 * Entrega da solicitação, em dois passos.
 *
 * Primeiro pergunta se a entrega deve virar venda. Só o "sim" abre o painel de
 * pagamento e baixa o estoque; o "não" marca como entregue sem mexer no estoque,
 * para quem controla o dinheiro por fora. Nos dois casos o líder recebe o
 * comprovante por e-mail.
 */
export function AtenderDialog({
  aberto,
  aoFechar,
  solicitacaoId,
  codigo,
  liderNome,
  congregacao,
  itens,
  podeEncerrarSemVenda,
}: {
  aberto: boolean
  aoFechar: () => void
  solicitacaoId: string
  codigo: string
  liderNome: string
  congregacao: string
  itens: ItemEntrega[]
  podeEncerrarSemVenda: boolean
}) {
  const [passo, setPasso] = useState<"pergunta" | "venda">("pergunta")
  const [pending, startTransition] = useTransition()
  const [quantidades, setQuantidades] = useState<Record<string, number>>(() =>
    Object.fromEntries(itens.map((i) => [i.id, i.quantidade]))
  )
  const [valores, setValores] = useState<Record<Forma, string>>({
    DINHEIRO: "",
    CARTAO: "",
    PIX: "",
  })

  const pagamentos = useMemo(
    () =>
      (Object.entries(valores) as [Forma, string][])
        .map(([forma, texto]) => ({ forma, valor: parseBRL(texto) ?? 0 }))
        .filter((p) => p.valor > 0),
    [valores]
  )
  const emDinheiro = soEmDinheiro(pagamentos)
  const totalNaForma = (dinheiro: boolean) =>
    itens.reduce(
      (acc, i) => acc + precoNaForma(i, dinheiro) * (quantidades[i.id] ?? 0),
      0
    )
  const total = totalNaForma(emDinheiro)
  const somaPagamentos = pagamentos.reduce((acc, p) => acc + p.valor, 0)
  const diferenca = total - somaPagamentos

  function fechar() {
    aoFechar()
    // Volta ao início para o próximo uso não abrir no painel de pagamento.
    setPasso("pergunta")
    setValores({ DINHEIRO: "", CARTAO: "", PIX: "" })
    setQuantidades(Object.fromEntries(itens.map((i) => [i.id, i.quantidade])))
  }

  function ajustar(itemId: string, delta: number) {
    const item = itens.find((i) => i.id === itemId)
    if (!item) return
    // Não passa do que o líder pediu.
    setQuantidades((prev) => ({
      ...prev,
      [itemId]: Math.min(item.quantidade, Math.max(0, (prev[itemId] ?? 0) + delta)),
    }))
  }

  /** Preenche a forma escolhida com tudo que ainda falta. */
  function preencherRestante(forma: Forma) {
    const restante = restanteNaForma(forma, pagamentos, totalNaForma)
    if (restante <= 0) return
    setValores((prev) => ({
      ...prev,
      [forma]: (restante / 100).toFixed(2).replace(".", ","),
    }))
  }

  function entregarSemVenda() {
    startTransition(async () => {
      const res = await encerrarSemVenda(solicitacaoId)
      if (res.ok) {
        toast.success(res.message)
        fechar()
      } else {
        toast.error(res.message)
      }
    })
  }

  function confirmarVenda() {
    if (total === 0) {
      toast.error("Nenhuma peça para entregar. Cancele a solicitação.")
      return
    }
    if (diferenca !== 0) {
      toast.error(
        diferenca > 0
          ? `Faltam ${formatarBRL(diferenca)} para fechar o total.`
          : `Os pagamentos passam ${formatarBRL(-diferenca)} do total.`
      )
      return
    }

    startTransition(async () => {
      const res = await atenderSolicitacaoComVenda(
        solicitacaoId,
        itens.map((i) => ({ itemId: i.id, quantidade: quantidades[i.id] ?? 0 })),
        pagamentos
      )
      if (res.ok) {
        toast.success(res.message)
        fechar()
      } else {
        toast.error(res.message)
      }
    })
  }

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {passo === "pergunta" ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Check className="size-5" /> Entregar {codigo}
              </DialogTitle>
              <DialogDescription>
                {congregacao} · {liderNome} — {itens.reduce((acc, i) => acc + i.quantidade, 0)} peça(s), total
                estimado de {formatarBRL(total)}.
              </DialogDescription>
            </DialogHeader>

            <p className="text-sm text-texto-medio">
              Deseja já abater do estoque e registrar os valores como uma venda?
            </p>

            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                className="h-auto flex-col items-start gap-1 py-3 text-left"
                onClick={() => setPasso("venda")}
                disabled={pending}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <ShoppingCart className="size-4" /> Sim, registrar venda
                </span>
                <span className="text-xs font-normal opacity-80">
                  Abre o painel de pagamento e baixa o estoque
                </span>
              </Button>
              {podeEncerrarSemVenda && (
                <Button
                  variant="outline"
                  className="h-auto flex-col items-start gap-1 py-3 text-left"
                  onClick={entregarSemVenda}
                  disabled={pending}
                >
                  <span className="flex items-center gap-2 font-semibold">
                    {pending ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <X className="size-4" />
                    )}
                    Não, só marcar entregue
                  </span>
                  <span className="text-xs font-normal text-texto-tenue">
                    Não registra venda nem mexe no estoque
                  </span>
                </Button>
              )}
            </div>

            <div className="flex justify-end">
              <Button variant="ghost" onClick={fechar} disabled={pending}>
                Cancelar
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShoppingCart className="size-5" /> Venda da solicitação{" "}
                {codigo}
              </DialogTitle>
              <DialogDescription>
                {congregacao} · {liderNome} — ajuste se levaram menos peças e
                registre como pagaram. O estoque baixa e a venda é registrada.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label>Peças</Label>
              {itens.map((item) => {
                const qtd = quantidades[item.id] ?? 0
                const mudou = qtd !== item.quantidade
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 rounded-xl border border-linha p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm font-medium text-texto-forte"
                        title={item.descricao}
                      >
                        {item.descricao}
                      </p>
                      <p className="text-xs text-texto-tenue">
                        {formatarBRL(precoNaForma(item, emDinheiro))} cada
                        {mudou && ` · pediu ${item.quantidade}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Diminuir ${item.descricao}`}
                        onClick={() => ajustar(item.id, -1)}
                      >
                        <Minus className="size-3.5" />
                      </Button>
                      <span className="w-8 text-center text-sm font-semibold">
                        {qtd}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label={`Aumentar ${item.descricao}`}
                        onClick={() => ajustar(item.id, 1)}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </div>
                    <span className="w-20 shrink-0 text-right text-sm font-semibold">
                      {formatarBRL(precoNaForma(item, emDinheiro) * qtd)}
                    </span>
                  </div>
                )
              })}
            </div>

            <div className="space-y-2">
              <Label>Pagamento (pode dividir entre as formas)</Label>
              {FORMAS_PAGAMENTO.map((f) => (
                <div key={f.value} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-sm text-texto-medio">
                    {f.label}
                  </span>
                  <Input
                    inputMode="decimal"
                    placeholder="R$ 0,00"
                    value={valores[f.value as Forma]}
                    onChange={(e) =>
                      setValores((prev) => ({
                        ...prev,
                        [f.value as Forma]: e.target.value,
                      }))
                    }
                    aria-label={`Valor em ${f.label}`}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    onClick={() => preencherRestante(f.value as Forma)}
                  >
                    Restante
                  </Button>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-xl bg-neutral-950 p-4 text-white">
              <div className="flex items-center justify-between">
                <span className="text-xs tracking-widest text-neutral-400 uppercase">
                  Total
                </span>
                <span className="text-xl font-bold">{formatarBRL(total)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-neutral-400">Informado</span>
                <span>{formatarBRL(somaPagamentos)}</span>
              </div>
              {diferenca !== 0 && (
                <div className="flex items-center justify-between text-sm font-semibold">
                  <span className="text-neutral-400">
                    {diferenca > 0 ? "Falta" : "Excedeu"}
                  </span>
                  <span
                    className={diferenca > 0 ? "text-amber-300" : "text-red-400"}
                  >
                    {formatarBRL(Math.abs(diferenca))}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setPasso("pergunta")}
                disabled={pending}
              >
                Voltar
              </Button>
              <Button
                onClick={confirmarVenda}
                disabled={pending || diferenca !== 0}
              >
                {pending && <Loader2 className="animate-spin" />}
                Confirmar entrega
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
