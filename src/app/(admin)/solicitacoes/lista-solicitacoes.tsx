"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import {
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Phone,
  Users,
} from "lucide-react"
import type { StatusSolicitacao } from "@prisma/client"
import { Button } from "@/components/ui/button"
import { NativeSelect } from "@/components/ui/native-select"
import { formatarBRL } from "@/lib/money"
import { cn } from "@/lib/utils"
import { definirStatusSolicitacao } from "@/server/solicitacoes"
import { AtenderDialog } from "./atender-dialog"

export type SolicitacaoView = {
  id: string
  codigo: string
  status: StatusSolicitacao
  evento: string
  congregacao: string
  setor: string
  liderNome: string
  liderTelefone: string
  observacoes: string | null
  criadoEm: string
  totalPecas: number
  totalPessoas: number
  valor: number
  pessoas: {
    id: string
    nome: string
    peca: string
    quantidade: number
    precoUnitario: number
  }[]
}

const ROTULO_STATUS: Record<StatusSolicitacao, string> = {
  ABERTA: "Aberta",
  EM_PRODUCAO: "Em produção",
  ATENDIDA: "Atendida",
  CANCELADA: "Cancelada",
}

const COR_STATUS: Record<StatusSolicitacao, string> = {
  ABERTA: "bg-primary text-neutral-950",
  EM_PRODUCAO: "bg-neutral-900 text-white",
  ATENDIDA: "bg-muted text-texto-fraco",
  CANCELADA: "bg-muted text-texto-tenue line-through",
}

type Permissoes = { podeGerenciar: boolean; podeEntregar: boolean }

function Cartao({
  s,
  podeGerenciar,
  podeEntregar,
}: { s: SolicitacaoView } & Permissoes) {
  const emAberto = s.status === "ABERTA" || s.status === "EM_PRODUCAO"
  const [aberto, setAberto] = useState(false)
  const [atendendo, setAtendendo] = useState(false)
  const [pending, startTransition] = useTransition()
  // O select é local para poder voltar sozinho quando "Atendida" só abre o
  // modal em vez de aplicar o status na hora.
  const [statusLocal, setStatusLocal] = useState<StatusSolicitacao>(s.status)

  function escolherStatus(status: StatusSolicitacao) {
    if (status === "ATENDIDA") {
      setStatusLocal(s.status) // desfaz visualmente; quem decide é o modal
      setAtendendo(true)
      return
    }
    setStatusLocal(status)
    startTransition(async () => {
      const res = await definirStatusSolicitacao(s.id, status)
      if (res.ok) toast.success(res.message)
      else {
        toast.error(res.message)
        setStatusLocal(s.status)
      }
    })
  }

  /** Lista nominal em texto — para colar no WhatsApp da produção. */
  function copiarLista() {
    const linhas = [
      `${s.codigo} — ${s.congregacao} (${s.setor})`,
      `Líder: ${s.liderNome} · ${s.liderTelefone}`,
      "",
      ...s.pessoas.map(
        (p) => `${p.nome} — ${p.peca}${p.quantidade > 1 ? ` (${p.quantidade})` : ""}`
      ),
      "",
      `Total: ${s.totalPecas} peça(s) para ${s.totalPessoas} pessoa(s)`,
    ]
    navigator.clipboard
      .writeText(linhas.join("\n"))
      .then(() => toast.success("Lista copiada."))
      .catch(() => toast.error("Não foi possível copiar."))
  }

  return (
    <div className="card-surface overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <button
          type="button"
          onClick={() => setAberto((v) => !v)}
          aria-expanded={aberto}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Users className="size-4 text-texto-fraco" />
          </span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-texto-tenue">
                {s.codigo}
              </span>
              <span className="truncate text-sm font-medium text-texto-forte">
                {s.congregacao}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  COR_STATUS[s.status]
                )}
              >
                {ROTULO_STATUS[s.status]}
              </span>
            </span>
            <span className="mt-0.5 block truncate text-xs text-texto-fraco">
              {s.setor} · {s.evento} · {s.criadoEm}
            </span>
          </span>
          <ChevronDown
            className={cn(
              "ml-auto size-4 shrink-0 text-texto-tenue transition-transform",
              aberto && "rotate-180"
            )}
          />
        </button>

        <div className="flex shrink-0 items-center gap-4 text-right">
          <div>
            <p className="text-sm font-bold text-texto-forte tabular-nums">
              {s.totalPecas}
            </p>
            <p className="text-[10px] tracking-wider text-texto-tenue uppercase">
              peças
            </p>
          </div>
          <div>
            <p className="text-sm font-bold text-texto-forte tabular-nums">
              {s.totalPessoas}
            </p>
            <p className="text-[10px] tracking-wider text-texto-tenue uppercase">
              pessoas
            </p>
          </div>
        </div>
      </div>

      {aberto && (
        <div className="border-t border-linha-suave bg-superficie-2/50 p-4">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-sm text-texto-medio">
              <Phone className="size-3.5 text-texto-tenue" />
              {s.liderNome} · {s.liderTelefone}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={copiarLista}>
                <Copy className="size-3.5" /> Copiar lista
              </Button>
              {podeGerenciar && (
                <div className="w-40">
                  <NativeSelect
                    value={statusLocal}
                    disabled={pending}
                    aria-label={`Status da solicitação ${s.codigo}`}
                    className="bg-superficie"
                    onChange={(e) =>
                      escolherStatus(e.target.value as StatusSolicitacao)
                    }
                  >
                    {(
                      Object.keys(ROTULO_STATUS) as StatusSolicitacao[]
                    ).map((st) => (
                      <option key={st} value={st}>
                        {ROTULO_STATUS[st]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              {!podeGerenciar && podeEntregar && emAberto && (
                <Button size="sm" onClick={() => setAtendendo(true)}>
                  <Check className="size-3.5" /> Entregar
                </Button>
              )}
              {pending && (
                <Loader2 className="size-4 animate-spin text-texto-tenue" />
              )}
            </div>
          </div>

          {s.observacoes && (
            <p className="mb-4 rounded-lg bg-superficie px-3 py-2 text-sm text-texto-medio">
              {s.observacoes}
            </p>
          )}

          <div className="overflow-hidden rounded-xl bg-superficie">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th-label pl-4">Pessoa</th>
                  <th className="th-label">Peça</th>
                  <th className="th-label pr-4 text-right">Qtd</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linha-suave">
                {s.pessoas.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 text-sm font-medium text-texto-forte">
                      {p.nome}
                    </td>
                    <td className="px-4 py-2.5 text-sm text-texto-medio">
                      {p.peca}
                    </td>
                    <td className="px-4 py-2.5 pr-4 text-right text-sm tabular-nums text-texto-forte">
                      {p.quantidade}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-right text-sm text-texto-fraco">
            Valor estimado:{" "}
            <strong className="text-texto-forte">{formatarBRL(s.valor)}</strong>
          </p>
        </div>
      )}

      <AtenderDialog
        aberto={atendendo}
        aoFechar={() => setAtendendo(false)}
        solicitacaoId={s.id}
        codigo={s.codigo}
        liderNome={s.liderNome}
        congregacao={s.congregacao}
        podeEncerrarSemVenda={podeGerenciar}
        itens={s.pessoas.map((p) => ({
          id: p.id,
          descricao: `${p.nome} — ${p.peca}`,
          quantidade: p.quantidade,
          precoUnitario: p.precoUnitario,
        }))}
      />
    </div>
  )
}

export function ListaSolicitacoes({
  solicitacoes,
  ...permissoes
}: {
  solicitacoes: SolicitacaoView[]
} & Permissoes) {
  if (solicitacoes.length === 0) {
    return (
      <div className="card-surface px-6 py-16 text-center">
        <p className="text-sm text-texto-tenue">
          Nenhuma solicitação ainda. Envie o link da solicitação aos líderes pela
          tela de Eventos.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {solicitacoes.map((s) => (
        <Cartao key={s.id} s={s} {...permissoes} />
      ))}
    </div>
  )
}
