"use client"

import { useMemo, useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import {
  CheckCircle2,
  Loader2,
  MessageCircle,
  Plus,
  Trash2,
  Users,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputNumero } from "@/components/ui/input-numero"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { formatarBRL } from "@/lib/money"
import { criarSolicitacao } from "@/server/solicitacoes"

export type Peca = {
  id: string
  label: string
  precoVenda: number
  disponivel: number
  imagemUrl: string | null
}

type Linha = { pessoaNome: string; pecaId: string; quantidade: number }

const linhaVazia = (pecaId = ""): Linha => ({
  pessoaNome: "",
  pecaId,
  quantidade: 1,
})

export function SolicitacaoForm({
  eventoId,
  pecas,
  setores,
  congregacoes,
}: {
  eventoId: string
  pecas: Peca[]
  setores: { id: string; nome: string }[]
  congregacoes: { id: string; nome: string; setorId: string; lider: string }[]
}) {
  const [pending, startTransition] = useTransition()
  const [codigo, setCodigo] = useState<string | null>(null)

  const [setorId, setSetorId] = useState("")
  const [congregacaoId, setCongregacaoId] = useState("")
  const [liderNome, setLiderNome] = useState("")
  const [liderTelefone, setLiderTelefone] = useState("")
  const [observacoes, setObservacoes] = useState("")
  const [linhas, setLinhas] = useState<Linha[]>([linhaVazia()])

  // Foca o nome da pessoa recém-adicionada, para dar para digitar em sequência.
  const nomesRef = useRef<(HTMLInputElement | null)[]>([])

  const congregacoesDoSetor = useMemo(
    () => congregacoes.filter((c) => c.setorId === setorId),
    [congregacoes, setorId]
  )

  const preenchidas = linhas.filter((l) => l.pessoaNome.trim() && l.pecaId)

  /** É isto que a loja quer saber: quantas de cada peça/tamanho no total. */
  const resumo = useMemo(() => {
    const porPeca = new Map<string, number>()
    for (const l of preenchidas) {
      porPeca.set(l.pecaId, (porPeca.get(l.pecaId) ?? 0) + l.quantidade)
    }
    return [...porPeca.entries()]
      .map(([pecaId, quantidade]) => {
        const peca = pecas.find((p) => p.id === pecaId)
        return {
          pecaId,
          label: peca?.label ?? "—",
          quantidade,
          subtotal: (peca?.precoVenda ?? 0) * quantidade,
        }
      })
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"))
  }, [preenchidas, pecas])

  /** Quantidade pedida de cada peça somando todas as linhas. */
  const pedidoPorPeca = useMemo(() => {
    const m = new Map<string, number>()
    for (const l of linhas) {
      if (!l.pecaId) continue
      m.set(l.pecaId, (m.get(l.pecaId) ?? 0) + l.quantidade)
    }
    return m
  }, [linhas])

  // Somar linhas é o que pega o caso de duas pessoas pedindo o mesmo tamanho:
  // cada linha cabe no saldo, mas o total estoura.
  const excedidas = pecas.filter(
    (p) => (pedidoPorPeca.get(p.id) ?? 0) > p.disponivel
  )

  const totalPecas = resumo.reduce((acc, r) => acc + r.quantidade, 0)
  // Quem pede duas peças ocupa duas linhas, mas conta como uma pessoa.
  const totalPessoas = new Set(
    preenchidas.map((l) => l.pessoaNome.trim().toLowerCase())
  ).size
  const totalValor = resumo.reduce((acc, r) => acc + r.subtotal, 0)

  const podeEnviar =
    congregacaoId.length > 0 &&
    liderNome.trim().length > 0 &&
    liderTelefone.trim().length >= 8 &&
    preenchidas.length > 0 &&
    excedidas.length === 0

  function atualizarLinha(index: number, patch: Partial<Linha>) {
    setLinhas((prev) =>
      prev.map((l, i) => (i === index ? { ...l, ...patch } : l))
    )
  }

  /** A nova linha herda a peça da anterior: em conferência quase todo mundo
   *  pede o mesmo modelo, mudando só o tamanho. */
  function adicionarLinha() {
    setLinhas((prev) => {
      const ultima = prev[prev.length - 1]
      return [...prev, linhaVazia(ultima?.pecaId ?? "")]
    })
    requestAnimationFrame(() => {
      const ultimo = nomesRef.current[linhas.length]
      ultimo?.focus()
    })
  }

  function aoEscolherCongregacao(id: string) {
    setCongregacaoId(id)
    // Adianta o nome cadastrado do líder; ele pode corrigir.
    const c = congregacoes.find((x) => x.id === id)
    if (c?.lider && !liderNome.trim()) setLiderNome(c.lider)
  }

  function enviar() {
    startTransition(async () => {
      const res = await criarSolicitacao({
        eventoId,
        congregacaoId,
        liderNome: liderNome.trim(),
        liderTelefone: liderTelefone.trim(),
        observacoes: observacoes.trim() || undefined,
        itens: preenchidas.map((l) => ({
          pessoaNome: l.pessoaNome.trim(),
          variacaoId: l.pecaId,
          quantidade: l.quantidade,
        })),
      })
      if (res.ok && res.codigo) setCodigo(res.codigo)
      else toast.error(res.message)
    })
  }

  if (codigo) {
    const congregacao = congregacoes.find((c) => c.id === congregacaoId)
    const mensagem = encodeURIComponent(
      `Solicitação ${codigo} enviada — ${congregacao?.nome ?? ""}: ` +
        `${totalPecas} peça(s) para ${totalPessoas} pessoa(s).`
    )
    return (
      <div className="rounded-2xl bg-white p-8 text-center">
        <CheckCircle2 className="mx-auto size-12 text-primary" />
        <h2 className="mt-4 text-lg font-semibold text-neutral-900">
          Solicitação enviada!
        </h2>
        <p className="mt-1 text-sm text-neutral-500">
          Guarde o código para acompanhar com a equipe:
        </p>
        <p className="my-5 rounded-xl bg-neutral-950 py-4 font-mono text-3xl font-bold tracking-widest text-white">
          {codigo}
        </p>
        <div className="mb-5 space-y-1 text-left">
          {resumo.map((r) => (
            <div
              key={r.pecaId}
              className="flex items-center justify-between gap-3 border-b border-neutral-100 py-1.5 text-sm"
            >
              <span className="min-w-0 truncate text-neutral-600">{r.label}</span>
              <span className="shrink-0 font-semibold text-neutral-900">
                {r.quantidade}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 pt-2 text-sm font-semibold">
            <span>
              {totalPecas} peça(s) · {totalPessoas} pessoa(s)
            </span>
            <span>{formatarBRL(totalValor)}</span>
          </div>
        </div>
        <a
          href={`https://wa.me/?text=${mensagem}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 px-4 py-2.5 text-sm font-medium transition-colors hover:bg-neutral-50"
        >
          <MessageCircle className="size-4" /> Enviar no WhatsApp
        </a>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 1. Quem está pedindo */}
      <section className="space-y-4 rounded-2xl bg-white p-6">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            1. Quem está solicitando
          </h2>
          <p className="mt-0.5 text-sm text-neutral-500">
            Identifique sua congregação para a equipe saber de onde vem o pedido.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="s-setor">Setor *</Label>
            <NativeSelect
              id="s-setor"
              value={setorId}
              onChange={(e) => {
                setSetorId(e.target.value)
                setCongregacaoId("")
              }}
            >
              <option value="">Escolha o setor</option>
              {setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="s-cong">Congregação *</Label>
            <NativeSelect
              id="s-cong"
              value={congregacaoId}
              onChange={(e) => aoEscolherCongregacao(e.target.value)}
              disabled={!setorId}
            >
              <option value="">
                {setorId ? "Escolha a congregação" : "Escolha o setor antes"}
              </option>
              {congregacoesDoSetor.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="s-lider">Seu nome *</Label>
            <Input
              id="s-lider"
              value={liderNome}
              onChange={(e) => setLiderNome(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="s-tel">Seu telefone *</Label>
            <Input
              id="s-tel"
              inputMode="tel"
              placeholder="(00) 00000-0000"
              value={liderTelefone}
              onChange={(e) => setLiderTelefone(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* 2. Lista nominal */}
      <section className="space-y-4 rounded-2xl bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">
              2. Quem vai receber
            </h2>
            <p className="mt-0.5 text-sm text-neutral-500">
              Uma linha por pessoa, com o tamanho de cada uma.
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">
            <Users className="size-3.5" />
            {totalPessoas} pessoa(s)
          </span>
        </div>

        <div className="space-y-2">
          {/* Cabeçalho só no desktop; no mobile cada linha já se explica. */}
          <div className="hidden gap-2 px-1 sm:grid sm:grid-cols-[1fr_1fr_5rem_2.5rem]">
            <span className="th-label bg-transparent px-0 py-0">Nome</span>
            <span className="th-label bg-transparent px-0 py-0">Peça</span>
            <span className="th-label bg-transparent px-0 py-0">Qtd</span>
            <span />
          </div>

          {linhas.map((linha, index) => {
            const peca = pecas.find((p) => p.id === linha.pecaId)
            const pedido = peca ? (pedidoPorPeca.get(peca.id) ?? 0) : 0
            const estourou = peca ? pedido > peca.disponivel : false
            return (
            <div key={index} className="space-y-1">
            <div
              className="grid gap-2 rounded-xl border border-neutral-200 p-2 sm:grid-cols-[1fr_1fr_5rem_2.5rem] sm:items-center sm:rounded-none sm:border-0 sm:p-0"
            >
              <Input
                ref={(el) => {
                  nomesRef.current[index] = el
                }}
                value={linha.pessoaNome}
                placeholder={`Nome da pessoa ${index + 1}`}
                aria-label={`Nome da pessoa ${index + 1}`}
                onChange={(e) =>
                  atualizarLinha(index, { pessoaNome: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    if (index === linhas.length - 1) adicionarLinha()
                    else nomesRef.current[index + 1]?.focus()
                  }
                }}
              />
              <NativeSelect
                value={linha.pecaId}
                aria-label={`Peça da pessoa ${index + 1}`}
                onChange={(e) =>
                  atualizarLinha(index, { pecaId: e.target.value })
                }
              >
                <option value="">Escolha a peça</option>
                {pecas.map((p) => (
                  <option key={p.id} value={p.id} disabled={p.disponivel <= 0}>
                    {p.label} · {formatarBRL(p.precoVenda)} ({p.disponivel}{" "}
                    disp.)
                  </option>
                ))}
              </NativeSelect>
              <InputNumero
                min={1}
                max={peca?.disponivel ?? 99}
                valor={linha.quantidade}
                aoMudar={(n) => atualizarLinha(index, { quantidade: n })}
                aria-label={`Quantidade da pessoa ${index + 1}`}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover pessoa ${index + 1}`}
                disabled={linhas.length === 1}
                onClick={() =>
                  setLinhas((prev) => prev.filter((_, i) => i !== index))
                }
              >
                <Trash2 className="size-4" />
              </Button>
            </div>

            {peca && (peca.imagemUrl || estourou) && (
              <div className="flex items-center gap-2 pl-1 sm:pl-0">
                {peca.imagemUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={peca.imagemUrl}
                    alt={peca.label}
                    className="size-12 shrink-0 rounded-lg border border-neutral-200 object-cover"
                  />
                )}
                {estourou && (
                  <p className="text-sm text-destructive">
                    Só há {peca.disponivel} disponível(is) de {peca.label}, e a
                    lista já pede {pedido}.
                  </p>
                )}
              </div>
            )}
            </div>
            )
          })}
        </div>

        <Button type="button" variant="outline" onClick={adicionarLinha}>
          <Plus className="size-4" /> Adicionar pessoa
        </Button>
        <p className="text-xs text-neutral-400">
          Dica: aperte Enter no nome para abrir a próxima linha já com a mesma
          peça.
        </p>
      </section>

      {/* 3. Resumo — o número que a loja precisa para produzir */}
      <section className="space-y-4 rounded-2xl bg-white p-6">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            3. Resumo do pedido
          </h2>
          <p className="mt-0.5 text-sm text-neutral-500">
            Confira os totais antes de enviar.
          </p>
        </div>

        {resumo.length === 0 ? (
          <p className="rounded-xl bg-neutral-50 px-4 py-6 text-center text-sm text-neutral-400">
            Preencha nome e peça acima para ver os totais.
          </p>
        ) : (
          <div className="space-y-1">
            {resumo.map((r) => (
              <div
                key={r.pecaId}
                className="flex items-center justify-between gap-3 border-b border-neutral-100 py-2 text-sm"
              >
                <span className="min-w-0 truncate text-neutral-600">
                  {r.label}
                </span>
                <span className="shrink-0 tabular-nums">
                  <strong className="text-neutral-900">{r.quantidade}</strong>
                  <span className="ml-3 text-neutral-400">
                    {formatarBRL(r.subtotal)}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="s-obs">Observações</Label>
          <Textarea
            id="s-obs"
            rows={2}
            placeholder="Algo que a equipe precise saber sobre este pedido"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
          />
        </div>

        {totalPecas > 0 && (
          <div className="flex items-center justify-between rounded-xl bg-neutral-950 px-4 py-3 text-white">
            <span className="text-xs tracking-widest text-neutral-400 uppercase">
              {totalPecas} peça(s) · {totalPessoas} pessoa(s)
            </span>
            <span className="text-xl font-bold">{formatarBRL(totalValor)}</span>
          </div>
        )}

        <Button
          size="lg"
          className="w-full rounded-xl"
          onClick={enviar}
          disabled={pending || !podeEnviar}
        >
          {pending && <Loader2 className="animate-spin" />}
          Enviar solicitação
        </Button>
        <p className="text-center text-xs text-neutral-400">
          O valor é uma estimativa; o pagamento é combinado com a equipe na
          entrega.
        </p>
      </section>
    </div>
  )
}
