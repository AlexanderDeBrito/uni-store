"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import Script from "next/script"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  entrarComGoogle,
  entrarComoLiderDeTeste,
  prepararLogin,
} from "@/server/pedido-lider"

type GoogleIdentity = {
  initialize(opcoes: {
    client_id: string
    nonce: string
    callback: (resposta: { credential: string }) => void
    auto_select: boolean
  }): void
  renderButton(
    elemento: HTMLElement,
    opcoes: { theme: string; size: string; text: string; locale: string }
  ): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}

const SEM_RESPOSTA =
  "Sem resposta do sistema. Confira a sua internet e recarregue a página."

/**
 * Identificação com a conta Google. O token que o botão devolve só vale depois
 * de conferido no servidor.
 */
export function PreLogin({
  clientId,
  simulado,
}: {
  clientId: string | null
  simulado: boolean
}) {
  const alvo = useRef<HTMLDivElement>(null)
  const preparando = useRef(false)
  const [scriptPronto, setScriptPronto] = useState(false)
  // Muda a cada recusa: o nonce é de uso único, e o botão precisa de outro.
  const [rodada, setRodada] = useState(0)
  const [erro, setErro] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (!clientId || !scriptPronto || preparando.current) return
    preparando.current = true
    prepararLogin()
      .then(({ nonce }) => {
        const google = window.google?.accounts.id
        if (!nonce || !google || !alvo.current) {
          setErro(SEM_RESPOSTA)
          return
        }
        google.initialize({
          client_id: clientId,
          nonce,
          auto_select: false,
          callback: ({ credential }) =>
            startTransition(async () => {
              setErro(null)
              try {
                const res = await entrarComGoogle(credential)
                if (!res.ok) {
                  setErro(res.message ?? SEM_RESPOSTA)
                  setRodada((r) => r + 1)
                }
              } catch {
                setErro(SEM_RESPOSTA)
              }
            }),
        })
        alvo.current.replaceChildren()
        google.renderButton(alvo.current, {
          theme: "outline",
          size: "large",
          text: "continue_with",
          locale: "pt-BR",
        })
      })
      .catch(() => setErro(SEM_RESPOSTA))
      .finally(() => {
        preparando.current = false
      })
  }, [clientId, scriptPronto, rodada])

  function entrarDeTeste(numero: 1 | 2) {
    startTransition(async () => {
      const res = await entrarComoLiderDeTeste(numero)
      if (!res.ok) setErro(res.message ?? SEM_RESPOSTA)
    })
  }

  return (
    <div className="space-y-5 rounded-2xl bg-white p-6 sm:p-8">
      <div>
        <h2 className="text-lg font-semibold text-neutral-900">
          Antes de pedir, identifique-se
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-neutral-700">
          Usamos a sua conta Google só para saber quem fez o pedido. Guardamos o
          seu nome, o seu e-mail e o identificador da conta. Isso não cria acesso
          ao sistema, e não vemos a sua senha nem os seus e-mails. O comprovante
          do pedido vai para esse e-mail.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-neutral-700">
          Ao continuar, você concorda com esse uso.
        </p>
      </div>

      {clientId && (
        <>
          <Script
            src="https://accounts.google.com/gsi/client"
            onReady={() => setScriptPronto(true)}
            onError={() =>
              setErro("Não foi possível carregar o Google. Recarregue a página.")
            }
          />
          <div ref={alvo} className="flex min-h-11 justify-center" />
        </>
      )}

      {pending && (
        <p className="flex items-center justify-center gap-2 text-sm text-neutral-700">
          <Loader2 className="size-4 animate-spin" /> Confirmando a sua conta
        </p>
      )}
      {erro && (
        <p role="alert" className="text-center text-sm font-medium text-destructive">
          {erro}
        </p>
      )}

      {simulado && (
        <div className="space-y-3 rounded-xl border-2 border-dashed border-destructive p-4">
          <p className="text-sm font-semibold text-destructive">
            AMBIENTE DE TESTE: entrar sem Google. Não existe em produção.
          </p>
          <div className="flex flex-wrap gap-2">
            {([1, 2] as const).map((n) => (
              <Button
                key={n}
                type="button"
                variant="outline"
                size="lg"
                disabled={pending}
                onClick={() => entrarDeTeste(n)}
              >
                Entrar como líder de teste {n}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
