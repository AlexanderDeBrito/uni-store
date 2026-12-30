import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Lista sem nada: o que falta, o próximo passo e o caminho até ele. */
export function EstadoVazio({
  icone: Icone,
  titulo,
  texto,
  acao,
}: {
  icone: LucideIcon
  titulo: string
  texto: string
  /** Só para quem pode abrir o destino (ver `pode`, em permissoes.ts). */
  acao?: React.ReactNode
}) {
  return (
    <div className="card-surface flex flex-col items-center px-6 py-14 text-center">
      <Icone className="size-10 text-texto-tenue" />
      <p className="mt-3 text-base font-semibold text-texto-forte">{titulo}</p>
      <p className="mt-1 max-w-md text-sm text-texto-fraco">{texto}</p>
      {acao && <div className="mt-5">{acao}</div>}
    </div>
  )
}

/** Vazio por causa do filtro: o caminho é o "Limpar filtros" logo acima. */
export function NadaNoFiltro({ icone, titulo }: { icone: LucideIcon; titulo: string }) {
  return (
    <EstadoVazio
      icone={icone}
      titulo={titulo}
      texto="Mude a busca ou use “Limpar filtros”."
    />
  )
}

/** Botão do estado vazio que leva à tela do pré-requisito. */
export function IrPara({ href, children }: { href: string; children: string }) {
  return (
    <Button
      variant="outline"
      className="rounded-xl"
      nativeButton={false}
      render={<Link href={href} />}
    >
      {children}
    </Button>
  )
}
