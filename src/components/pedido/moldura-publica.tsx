import { MarcaCompleta } from "@/components/layout/marca"

/** Moldura das páginas públicas: sem menu e sem nada do sistema interno. */
export function MolduraPublica({
  etiqueta,
  titulo,
  explicacao,
  children,
}: {
  etiqueta: string
  titulo?: string
  /** Para que serve esta página, em uma ou duas frases. */
  explicacao?: string
  children: React.ReactNode
}) {
  return (
    <main className="flex min-h-screen flex-col bg-neutral-950 px-4 py-10">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <MarcaCompleta tamanho={96} priority />
          <p className="mt-5 text-xs font-semibold tracking-[0.3em] text-primary uppercase">
            {etiqueta}
          </p>
          {titulo && (
            <h1 className="mt-2 text-3xl font-bold text-balance break-words text-white">
              {titulo}
            </h1>
          )}
          {explicacao && (
            <p className="mt-3 max-w-prose text-sm text-neutral-300">{explicacao}</p>
          )}
        </div>
        {children}
      </div>
    </main>
  )
}

export function AvisoPublico({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-2xl bg-white p-8 text-center">
      <h2 className="text-lg font-semibold text-neutral-900">{titulo}</h2>
      <p className="mt-2 text-sm text-neutral-600">{texto}</p>
    </div>
  )
}
