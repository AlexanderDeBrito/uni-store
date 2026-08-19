import Image from "next/image"
import { cn } from "@/lib/utils"

/**
 * Marca do UNI STORE.
 *
 * Os arquivos em /public/brand já vêm com o fundo laranja (#FF8201) da marca —
 * por isso não levam caixa branca nem contêiner colorido atrás, só o
 * arredondamento dos cantos.
 */

/** Símbolo isolado, quadrado. Para sidebar, header e avatares. */
export function Marca({
  tamanho = 32,
  className,
  priority = false,
}: {
  tamanho?: number
  className?: string
  priority?: boolean
}) {
  return (
    <Image
      src="/brand/uni-store-marca.png"
      alt="UNI STORE"
      width={tamanho}
      height={tamanho}
      priority={priority}
      className={cn("rounded-lg", className)}
    />
  )
}

/** Assinatura completa "UNI STORE". Para telas de entrada e páginas públicas. */
export function MarcaCompleta({
  tamanho = 160,
  className,
  priority = false,
}: {
  tamanho?: number
  className?: string
  priority?: boolean
}) {
  return (
    <Image
      src="/brand/uni-store-horizontal.png"
      alt="UNI STORE"
      width={tamanho}
      height={tamanho}
      priority={priority}
      className={cn("rounded-2xl", className)}
    />
  )
}
