"use client"

import { useActionState, useState } from "react"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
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
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { formatarBRL } from "@/lib/money"
import { estadoInicial } from "@/server/action-state"
import { salvarEvento } from "@/server/eventos"
import type { ProdutoLink } from "./link-dialog"

type Evento = {
  id: string
  nome: string
  descricao: string | null
  local: string | null
}

export function EventoDialog({
  evento,
  produtos = [],
  selecionadosIniciais = [],
  trigger,
}: {
  evento?: Evento
  produtos?: ProdutoLink[]
  selecionadosIniciais?: string[]
  trigger: React.ReactElement
}) {
  const [open, setOpen] = useState(false)
  const [selecionados, setSelecionados] =
    useState<string[]>(selecionadosIniciais)

  // Fechar dentro da própria action evita o setState-em-effect.
  const [state, action, pending] = useActionState(async (
    prev: typeof estadoInicial,
    formData: FormData
  ) => {
    const res = await salvarEvento(prev, formData)
    if (res.ok) {
      toast.success(res.message)
      setOpen(false)
    }
    return res
  }, estadoInicial)

  function alternar(id: string) {
    setSelecionados((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const dados = (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="ev-nome">Nome do evento *</Label>
        <Input
          id="ev-nome"
          name="nome"
          defaultValue={evento?.nome}
          placeholder='Ex: "Conferência 2026", "Vigília"'
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ev-desc">Descrição</Label>
        <Textarea
          id="ev-desc"
          name="descricao"
          rows={2}
          defaultValue={evento?.descricao ?? ""}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ev-local">Local</Label>
        <Input id="ev-local" name="local" defaultValue={evento?.local ?? ""} />
      </div>
      {!evento && (
        <div className="space-y-2">
          <Label htmlFor="ev-inicio">Data de início *</Label>
          <Input id="ev-inicio" name="dataInicio" type="date" required />
          <p className="text-xs text-texto-tenue">
            O evento nasce Planejado, com os dois links fechados. Datas, status e
            publicação ficam em “Configurar links”.
          </p>
        </div>
      )}
    </div>
  )

  const pecas = (
    <div className="space-y-2">
      <Label>Peças disponíveis nos links</Label>
      <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-linha p-2">
        {produtos.length === 0 && (
          <p className="p-3 text-sm text-texto-tenue">
            Nenhum produto cadastrado ainda.
          </p>
        )}
        {produtos.map((p) => {
          const marcado = selecionados.includes(p.id)
          return (
            <label
              key={p.id}
              className={`flex cursor-pointer items-center gap-3 rounded-lg p-2.5 transition-colors ${
                marcado ? "bg-muted" : "hover:bg-superficie-2"
              }`}
            >
              <input
                type="checkbox"
                checked={marcado}
                onChange={() => alternar(p.id)}
                className="size-4 accent-primary"
              />
              <span
                className="min-w-0 flex-1 truncate text-sm text-texto-medio"
                title={p.label}
              >
                {p.label}
              </span>
              <span className="shrink-0 text-sm font-medium text-texto-medio">
                {formatarBRL(p.precoVenda)}
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                  p.disponivel === 0
                    ? "bg-destructive/10 text-destructive"
                    : "bg-muted text-texto-medio"
                }`}
              >
                {p.disponivel} disp.
              </span>
            </label>
          )
        })}
      </div>
      <p className="text-xs text-texto-tenue">
        {selecionados.length} peça{selecionados.length === 1 ? "" : "s"}{" "}
        selecionada{selecionados.length === 1 ? "" : "s"}
      </p>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{evento ? "Editar evento" : "Novo evento"}</DialogTitle>
          <DialogDescription>
            {evento
              ? "Dados do evento e peças que aparecem nos dois links públicos."
              : "O evento tem dois links públicos: o de reserva e o de pedido do líder."}
          </DialogDescription>
        </DialogHeader>

        <form action={action} className="space-y-4">
          {evento && <input type="hidden" name="id" value={evento.id} />}

          {/* Fora das abas de propósito: um painel desmontado não enviaria os
              checkboxes, e salvar os dados apagaria as peças do link. */}
          {evento &&
            selecionados.map((id) => (
              <input key={id} type="hidden" name="variacaoIds" value={id} />
            ))}

          {evento ? (
            <Tabs defaultValue="dados">
              <TabsList className="mb-4 w-full">
                <TabsTrigger value="dados">Dados</TabsTrigger>
                <TabsTrigger value="pecas">
                  Peças ({selecionados.length})
                </TabsTrigger>
              </TabsList>
              <TabsContent value="dados">{dados}</TabsContent>
              <TabsContent value="pecas">{pecas}</TabsContent>
            </Tabs>
          ) : (
            dados
          )}

          {!state.ok && state.message && (
            <p className="text-sm font-medium text-destructive">
              {state.message}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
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
  )
}
