"use client"

import { Button } from "@/components/ui/button"

/** Sem o detalhe do erro: vale também para as páginas públicas. */
export default function Erro({ reset }: { reset: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-fundo-app p-4">
      <div className="card-surface w-full max-w-md p-8 text-center">
        <h1 className="text-lg font-semibold text-texto-forte">
          Algo não funcionou
        </h1>
        <p className="mt-2 text-sm text-texto-fraco">
          Não foi possível abrir esta página. Confira a internet e tente de novo.
        </p>
        <Button className="mt-5 rounded-xl" onClick={reset}>
          Tentar de novo
        </Button>
      </div>
    </main>
  )
}
