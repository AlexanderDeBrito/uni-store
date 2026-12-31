import { Fragment } from "react"
import {
  COLUNAS_DO_CONSOLIDADO,
  type Consolidado,
  type Quantidades,
} from "@/lib/consolidado-solicitacoes"
import { cn } from "@/lib/utils"

/** "A produzir" em destaque; as outras colunas são só acompanhamento. */
function Numeros({ q, forte }: { q: Quantidades; forte?: boolean }) {
  return COLUNAS_DO_CONSOLIDADO.map(({ chave }, i) => (
    <td
      key={chave}
      className={cn(
        "px-4 py-2.5 text-right tabular-nums last:pr-6",
        i === 0
          ? "bg-accent/40 font-bold text-texto-forte"
          : forte
            ? "font-semibold text-texto-medio"
            : "text-texto-fraco"
      )}
    >
      {q[chave]}
    </td>
  ))
}

export function TabelaConsolidada({ modelos, total }: Consolidado) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="th-label pl-6">Cor</th>
            <th className="th-label">Tamanho</th>
            {COLUNAS_DO_CONSOLIDADO.map((c) => (
              <th key={c.chave} className="th-label text-right last:pr-6">
                {c.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-linha-suave">
          {modelos.map((m) => (
            <Fragment key={m.chave}>
              <tr className="bg-superficie-2/70">
                <th
                  colSpan={2}
                  scope="rowgroup"
                  className="py-2.5 pr-4 pl-6 text-left font-semibold text-texto-forte"
                >
                  {m.nome}
                  {m.semModelo && (
                    <span className="block text-xs font-normal text-texto-fraco">
                      Sem modelo cadastrado: não entra no pedido de produção
                    </span>
                  )}
                </th>
                <Numeros q={m.total} forte />
              </tr>
              {m.linhas.map((l) => (
                <tr key={`${l.cor}|${l.tamanho}`}>
                  <td className="py-2.5 pr-4 pl-6 text-texto-medio">
                    {l.cor || "Única"}
                  </td>
                  <td className="px-4 py-2.5 text-texto-medio">
                    {l.tamanho || "Único"}
                  </td>
                  <Numeros q={l.quantidades} />
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-linha bg-superficie-2">
            <th
              colSpan={2}
              scope="row"
              className="py-3 pr-4 pl-6 text-left font-semibold text-texto-forte"
            >
              Total geral
            </th>
            <Numeros q={total} forte />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}
