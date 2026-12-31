"use client"

import { useState, useTransition } from "react"
import { CheckCircle2, LogOut, Pencil } from "lucide-react"
import { ResumoDoPedido } from "@/components/pedido/resumo-pedido"
import { Button } from "@/components/ui/button"
import type { PedidoVisto } from "@/lib/acompanhamento"
import { sairDoPedido } from "@/server/pedido-lider"
import {
  FormularioDoPedido,
  type Conteudo,
  type Opcoes,
} from "./formulario-do-pedido"

/** Área do líder já identificado: o pedido dele, ou o formulário para fazê-lo. */
export function PedidoDoLider({
  slug,
  lider,
  pedido,
  conteudo,
  versao,
  trava,
  ...opcoes
}: {
  slug: string
  lider: { nome: string; email: string }
  pedido: PedidoVisto | null
  conteudo: Conteudo | null
  versao: number | null
  /** Por que não dá para pedir nem alterar; null = pode. */
  trava: string | null
} & Opcoes) {
  const [editando, setEditando] = useState(false)
  const [enviado, setEnviado] = useState<{
    codigo: string
    mensagem: string
  } | null>(null)
  const [saindo, startTransition] = useTransition()

  const mostrarFormulario = !trava && (pedido ? editando : !enviado)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-6 py-4">
        <div className="min-w-0 text-sm">
          <p className="font-medium break-words text-neutral-900">{lider.nome}</p>
          <p className="break-all text-neutral-600">{lider.email}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={saindo}
          onClick={() =>
            startTransition(async () => {
              await sairDoPedido()
              // Carga nova: em computador dividido, o pedido de quem saiu não
              // fica na memória da página para a próxima pessoa.
              window.location.reload()
            })
          }
        >
          <LogOut /> Sair ou trocar de conta
        </Button>
      </div>

      {enviado && !editando && (
        <div role="status" className="rounded-2xl bg-white p-6 text-center">
          <CheckCircle2 className="mx-auto size-10 text-primary" />
          <h2 className="mt-3 text-lg font-semibold text-neutral-900">
            {enviado.mensagem}
          </h2>
          <p className="mt-1 text-sm text-neutral-700">
            Protocolo <strong className="font-mono">{enviado.codigo}</strong>. O
            comprovante vai para {lider.email}. Se não chegar em alguns minutos,
            confira a caixa de spam.
          </p>
        </div>
      )}

      {mostrarFormulario ? (
        <FormularioDoPedido
          slug={slug}
          nomeDoGoogle={lider.nome}
          email={lider.email}
          inicial={conteudo}
          versao={versao}
          aoEnviar={(codigo, mensagem) => {
            setEnviado({ codigo, mensagem })
            setEditando(false)
          }}
          aoDesistir={pedido ? () => setEditando(false) : undefined}
          {...opcoes}
        />
      ) : (
        <>
          {pedido && (
            <div className="space-y-5 rounded-2xl bg-white p-6">
              <ResumoDoPedido pedido={pedido} />
              {!trava && (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => setEditando(true)}
                >
                  <Pencil /> Alterar pedido
                </Button>
              )}
            </div>
          )}
          {trava && (
            <p className="rounded-2xl bg-white px-6 py-4 text-sm text-neutral-800">
              {trava}
            </p>
          )}
        </>
      )}
    </div>
  )
}
