"use client"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { O_QUE_E } from "@/lib/constantes"
import type { LinhaDeEstoque } from "@/lib/estoque-consulta"

/** Quantidade reservada que abre a lista de quem está segurando as peças. */
export function ReservadoDialog({ linha }: { linha: LinhaDeEstoque }) {
  const explicado = linha.presas.reduce((a, p) => a + p.quantidade, 0)
  const semOrigem = linha.reservado - explicado
  const nome = `${linha.produto} ${linha.variacao}`

  return (
    <Dialog>
      <DialogTrigger
        className="-my-2 -mr-2 rounded-md p-2 font-medium text-texto-forte underline underline-offset-4"
        aria-label={`${linha.reservado} reservadas de ${nome}: ver de onde vêm`}
      >
        {linha.reservado}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug">{nome}</DialogTitle>
          <DialogDescription>
            Reservas de evento que seguram estas peças e até quando.{" "}
            {O_QUE_E.pedido}
          </DialogDescription>
        </DialogHeader>

        <p className="rounded-xl bg-muted px-4 py-3 text-sm text-texto-medio tabular-nums">
          Saldo {linha.saldo} − reservado {linha.reservado} ={" "}
          <strong className="text-texto-forte">
            {linha.disponivel} {linha.disponivel === 1 ? "disponível" : "disponíveis"}
          </strong>
        </p>

        <ul className="divide-y divide-linha-suave">
          {linha.presas.map((p) => (
            <li
              key={p.codigo}
              className="flex items-start justify-between gap-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium text-texto-forte">
                  Reserva {p.codigo}
                </p>
                <p className="text-texto-fraco">
                  {p.evento} · {p.validade}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">
                {p.quantidade} un.
              </span>
            </li>
          ))}
          {semOrigem !== 0 && (
            <li className="py-2.5 text-sm text-destructive">
              O reservado não bate com as reservas em aberto (diferença de{" "}
              {Math.abs(semOrigem)} un.). Avise o administrador.
            </li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
