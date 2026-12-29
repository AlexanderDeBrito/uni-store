"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  Ban,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Mail,
  PackageCheck,
  Phone,
  ThumbsUp,
  Users,
} from "lucide-react"
import type { StatusEmail, StatusSolicitacao } from "@prisma/client"
import { Button } from "@/components/ui/button"
import { formatarBRL } from "@/lib/money"
import { cn } from "@/lib/utils"
import { STATUS_SOLICITACAO, podeMudarStatus } from "@/lib/solicitacao-status"
import type { SolicitacaoView } from "@/lib/solicitacoes-consulta"
import type { ActionState } from "@/server/action-state"
import {
  aprovarSolicitacao,
  marcarPronta,
  reenviarEmail,
} from "@/server/solicitacoes"
import { AtenderDialog } from "./atender-dialog"
import { CancelarDialog } from "./cancelar-dialog"

const COR_STATUS: Record<StatusSolicitacao, string> = {
  ABERTA: "bg-primary text-neutral-950",
  APROVADA: "bg-accent text-accent-foreground",
  PRONTA: "bg-primary text-neutral-950",
  EM_PRODUCAO: "bg-neutral-900 text-white",
  ATENDIDA: "bg-muted text-texto-fraco",
  CANCELADA: "bg-muted text-texto-tenue line-through",
}

const ROTULO_EMAIL: Record<StatusEmail, string> = {
  PENDENTE: "Na fila",
  ENVIADO: "Enviado",
  FALHOU: "Falhou",
}

type Permissoes = { podeGerenciar: boolean; podeEntregar: boolean }

function Cartao({
  s,
  podeGerenciar,
  podeEntregar,
}: { s: SolicitacaoView } & Permissoes) {
  const [aberto, setAberto] = useState(false)
  const [atendendo, setAtendendo] = useState(false)
  const [pending, startTransition] = useTransition()
  const [cancelando, setCancelando] = useState(false)

  function executar(acao: () => Promise<ActionState>) {
    startTransition(async () => {
      try {
        const res = await acao()
        if (res.ok) toast.success(res.message)
        else toast.error(res.message)
      } catch {
        toast.error("Sem resposta do sistema. Confira a lista antes de repetir.")
      }
    })
  }

  /** Lista nominal em texto — para colar no WhatsApp da produção. */
  function copiarLista() {
    const linhas = [
      `${s.codigo} — ${s.congregacao} (${s.setor})`,
      `Líder: ${[s.liderNome, s.liderTelefone].filter(Boolean).join(" · ")}`,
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
                {STATUS_SOLICITACAO[s.status]}
              </span>
            </span>
            <span className="mt-0.5 block truncate text-xs text-texto-fraco">
              {s.setor} · {s.evento} · {s.criadoEm}
            </span>
            <span className="mt-0.5 block text-xs break-words text-texto-fraco">
              {s.producao && `Produção: ${s.producao} · `}
              {s.pagamento}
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
              {[s.liderNome, s.liderTelefone].filter(Boolean).join(" · ")}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={copiarLista}>
                <Copy className="size-3.5" /> Copiar lista
              </Button>
              {podeGerenciar && podeMudarStatus(s.status, "APROVADA") && (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    executar(() => aprovarSolicitacao(s.id, s.alteracoesLider))
                  }
                >
                  <ThumbsUp className="size-3.5" /> Aprovar
                </Button>
              )}
              {podeGerenciar && podeMudarStatus(s.status, "PRONTA") && (
                <Button
                  size="sm"
                  disabled={pending}
                  // Fica onde estava "Aprovar": clique duplo lá não pode pular a etapa.
                  onClick={(e) => {
                    if (e.detail <= 1) executar(() => marcarPronta(s.id))
                  }}
                >
                  <PackageCheck className="size-3.5" /> Marcar pronto
                </Button>
              )}
              {podeEntregar && podeMudarStatus(s.status, "ATENDIDA") && (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => setAtendendo(true)}
                >
                  <Check className="size-3.5" /> Entregar
                </Button>
              )}
              {podeGerenciar && podeMudarStatus(s.status, "CANCELADA") && (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() => setCancelando(true)}
                >
                  <Ban className="size-3.5" /> Cancelar pedido
                </Button>
              )}
              {pending && (
                <Loader2 className="size-4 animate-spin text-texto-tenue" />
              )}
            </div>
          </div>

          <dl className="mb-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-texto-fraco">Enviado por (conta Google)</dt>
              <dd className="break-words text-texto-forte">
                {s.solicitante
                  ? `${s.solicitante.nome} · ${s.solicitante.email}`
                  : "Pedido antigo, sem identificação"}
              </dd>
            </div>
            <div>
              <dt className="text-texto-fraco">Pagamento pretendido</dt>
              <dd className="text-texto-forte">
                {s.pagamentoPretendido ?? "Não informado"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-fraco">Pagamento feito</dt>
              <dd className="break-words text-texto-forte">{s.pagamento}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-fraco">Pedido de produção</dt>
              <dd className="break-words text-texto-forte">
                {s.producao ?? "Não entrou em nenhum"}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-texto-fraco">Venda da entrega</dt>
              <dd className="break-words text-texto-forte">
                {s.venda?.texto ?? "Nenhuma"}
                {s.venda?.editarEm && (
                  <Link
                    href={s.venda.editarEm}
                    className="ml-2 underline underline-offset-4"
                  >
                    Abrir venda
                  </Link>
                )}
              </dd>
            </div>
          </dl>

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

          <div className="mt-4 grid gap-6 border-t border-linha-suave pt-4 lg:grid-cols-2">
            <section>
              <h3 className="text-sm font-semibold text-texto-forte">Histórico</h3>
              {s.historico.length === 0 ? (
                <p className="mt-2 text-sm text-texto-fraco">
                  Sem registros: o pedido é anterior ao histórico.
                </p>
              ) : (
                <ol className="mt-2 space-y-2 text-sm">
                  {s.historico.map((h) => (
                    <li key={h.id}>
                      <p className="break-words text-texto-medio">{h.descricao}</p>
                      <p className="text-xs text-texto-fraco">
                        {h.quando} · {h.quem}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section>
              <h3 className="text-sm font-semibold text-texto-forte">
                E-mails ao líder
              </h3>
              {s.emails.length === 0 ? (
                <p className="mt-2 text-sm text-texto-fraco">Nenhum e-mail.</p>
              ) : (
                <ul className="mt-2 space-y-3 text-sm">
                  {s.emails.map((e) => (
                    <li key={e.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-texto-medio">{e.assunto}</p>
                        <p className="text-xs break-words text-texto-fraco">
                          <span
                            className={cn(
                              "font-semibold",
                              e.status === "FALHOU" && "text-destructive"
                            )}
                          >
                            {ROTULO_EMAIL[e.status]}
                          </span>{" "}
                          · {e.quando} · {e.destinatario}
                          {e.tentativas > 1 && ` · ${e.tentativas} tentativas`}
                        </p>
                        {e.erro && (
                          <p className="text-xs text-destructive">{e.erro}</p>
                        )}
                      </div>
                      {podeGerenciar && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          aria-label={`Reenviar: ${e.assunto}`}
                          onClick={() => executar(() => reenviarEmail(e.id))}
                        >
                          <Mail className="size-3.5" /> Reenviar
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      <CancelarDialog
        aberto={cancelando}
        aoFechar={() => setCancelando(false)}
        solicitacaoId={s.id}
        codigo={s.codigo}
        avisaLider={s.solicitante !== null}
      />
      <AtenderDialog
        // Quantidades partem do pedido como está gravado agora.
        key={s.pessoas.map((p) => p.id).join()}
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
  filtrou,
  ...permissoes
}: {
  solicitacoes: SolicitacaoView[]
  /** Muda o texto do vazio: nada no filtro ou nenhum pedido ainda. */
  filtrou: boolean
} & Permissoes) {
  if (solicitacoes.length === 0) {
    return (
      <div className="card-surface px-6 py-16 text-center">
        <p className="text-sm text-texto-tenue">
          {filtrou
            ? "Nenhuma solicitação neste filtro. Mude a busca ou limpe os filtros."
            : "Nenhuma solicitação ainda. Publique o link de pedido na tela de Eventos e envie aos líderes."}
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
