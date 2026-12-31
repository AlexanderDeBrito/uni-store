import Link from "next/link"
import { ChevronRight, Circle, CircleCheck } from "lucide-react"
import type { Passo } from "@/lib/primeiros-passos"

export function PrimeirosPassos({ passos }: { passos: Passo[] }) {
  const feitos = passos.filter((p) => p.feito).length

  return (
    <section className="card-surface mb-6 overflow-hidden">
      <div className="border-b border-linha-suave px-6 py-5">
        <h2 className="text-base font-semibold text-texto-forte">
          Primeiros passos
        </h2>
        <p className="mt-0.5 text-sm text-texto-fraco">
          {feitos} de {passos.length} feitos. Siga a ordem: cada passo libera o
          próximo.
        </p>
      </div>
      <ol className="divide-y divide-linha-suave">
        {passos.map((p) => (
          <li key={p.href}>
            <Link
              href={p.href}
              className="flex items-center gap-3 px-6 py-3.5 transition-colors hover:bg-superficie-2"
            >
              {p.feito ? (
                <CircleCheck className="size-5 shrink-0 text-primary" />
              ) : (
                <Circle className="size-5 shrink-0 text-texto-tenue" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-texto-forte">
                  {p.titulo}
                </span>
                <span className="block text-xs text-texto-fraco">
                  {p.descricao}
                </span>
              </span>
              <span className="shrink-0 text-xs font-medium text-texto-fraco">
                {p.feito ? "Feito" : "Falta"}
              </span>
              <ChevronRight className="size-4 shrink-0 text-texto-tenue" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
