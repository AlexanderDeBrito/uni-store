/** Cabeçalho padrão das páginas: etiqueta, título, subtítulo e ação à direita. */
export function PageHeader({
  eyebrow,
  titulo,
  subtitulo,
  acao,
}: {
  eyebrow: string
  titulo: string
  subtitulo?: string
  acao?: React.ReactNode
}) {
  return (
    <div
      data-tour="cabecalho"
      className="mb-6 flex flex-wrap items-start justify-between gap-3"
    >
      <div className="min-w-0">
        <p className="eyebrow mb-1">{eyebrow}</p>
        <h1 className="text-2xl font-bold tracking-tight break-words text-texto-forte">
          {titulo}
        </h1>
        {subtitulo && (
          <p className="mt-0.5 text-sm text-texto-fraco">{subtitulo}</p>
        )}
      </div>
      {acao && <div data-tour="acao">{acao}</div>}
    </div>
  )
}
