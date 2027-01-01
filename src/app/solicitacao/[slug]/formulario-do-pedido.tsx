"use client"

import { useRef, useState, useTransition } from "react"
import { flushSync } from "react-dom"
import { useRouter } from "next/navigation"
import { ArrowLeft, Loader2, Plus, Send, Trash2 } from "lucide-react"
import { AvisoSaida } from "@/components/aviso-saida"
import { TabelaDePecas } from "@/components/pedido/resumo-pedido"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputNumero } from "@/components/ui/input-numero"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { FORMAS_PAGAMENTO, labelFormaPagamento } from "@/lib/constantes"
import { formatarBRL } from "@/lib/money"
import { descreverPrecos, precoNaForma } from "@/lib/preco"
import { MAXIMO_DE_LINHAS, MAXIMO_POR_LINHA } from "@/lib/pedido-lider"
import { enviarPedido } from "@/server/pedido-lider"

type Forma = (typeof FORMAS_PAGAMENTO)[number]["value"]
type Linha = { pessoaNome: string; variacaoId: string; quantidade: number }

export type Conteudo = {
  congregacaoId: string
  liderNome: string
  liderTelefone: string
  formaPagamento: Forma | ""
  observacoes: string
  itens: Linha[]
}

export type Opcoes = {
  pecas: {
    id: string
    descricao: string
    precoVenda: number
    precoDinheiro: number | null
    imagemUrl: string | null
  }[]
  setores: { id: string; nome: string }[]
  congregacoes: { id: string; nome: string; setorId: string }[]
  maximoDePecas: number | null
}

const SEM_RESPOSTA =
  "Sem resposta do sistema. Envie de novo: se o pedido já foi gravado, ele não será duplicado."

export function FormularioDoPedido({
  slug,
  nomeDoGoogle,
  email,
  inicial,
  versao,
  aoEnviar,
  aoDesistir,
  pecas,
  setores,
  congregacoes,
  maximoDePecas,
}: {
  slug: string
  nomeDoGoogle: string
  email: string
  inicial: Conteudo | null
  versao: number | null
  aoEnviar: (codigo: string, mensagem: string) => void
  /** Só ao alterar: volta ao pedido como está gravado. */
  aoDesistir?: () => void
} & Opcoes) {
  const router = useRouter()
  const [aoAbrir] = useState<Conteudo>(() => ({
    congregacaoId: inicial?.congregacaoId ?? "",
    liderNome: inicial?.liderNome ?? nomeDoGoogle,
    liderTelefone: inicial?.liderTelefone ?? "",
    formaPagamento: inicial?.formaPagamento ?? "",
    observacoes: inicial?.observacoes ?? "",
    // Peça que saiu da campanha volta vazia, para o líder escolher outra.
    itens: inicial?.itens.map((i) => ({
      ...i,
      variacaoId: pecas.some((p) => p.id === i.variacaoId) ? i.variacaoId : "",
    })) ?? [{ pessoaNome: "", variacaoId: "", quantidade: 1 }],
  }))
  const [dados, setDados] = useState(aoAbrir)
  const [setorId, setSetorId] = useState(
    () => congregacoes.find((c) => c.id === aoAbrir.congregacaoId)?.setorId ?? ""
  )
  // Uma chave por linha: remover do meio não pode trocar o texto das outras.
  const [chaves, setChaves] = useState(() => aoAbrir.itens.map((_, i) => i))
  const proximaChave = useRef(aoAbrir.itens.length)
  const nomes = useRef(new Map<number, HTMLInputElement>())
  const topo = useRef<HTMLDivElement>(null)

  const [revisando, setRevisando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const congregacao = congregacoes.find((c) => c.id === dados.congregacaoId)
  const setor = setores.find((s) => s.id === setorId)
  const resumo = resumir(
    dados.itens,
    pecas,
    dados.formaPagamento === "DINHEIRO"
  )

  if (pecas.length === 0) {
    return (
      <p className="rounded-2xl bg-white p-6 text-center text-sm text-neutral-800">
        As peças desta campanha ainda não foram definidas. Tente novamente em
        breve.
      </p>
    )
  }

  function mudar(campos: Partial<Conteudo>) {
    setDados((atual) => ({ ...atual, ...campos }))
  }

  function mudarLinha(indice: number, campos: Partial<Linha>) {
    setDados((atual) => ({
      ...atual,
      itens: atual.itens.map((l, i) => (i === indice ? { ...l, ...campos } : l)),
    }))
  }

  /** A nova linha herda a peça da anterior: quase todos pedem o mesmo modelo. */
  function adicionarLinha() {
    if (dados.itens.length >= MAXIMO_DE_LINHAS) return
    const chave = proximaChave.current++
    const variacaoId = dados.itens.at(-1)?.variacaoId ?? ""
    // Desenha já: quem digita rápido não pode escrever ainda na linha anterior.
    flushSync(() => {
      mudar({
        itens: [...dados.itens, { pessoaNome: "", variacaoId, quantidade: 1 }],
      })
      setChaves([...chaves, chave])
    })
    nomes.current.get(chave)?.focus()
  }

  function removerLinha(indice: number) {
    mudar({ itens: dados.itens.filter((_, i) => i !== indice) })
    setChaves(chaves.filter((_, i) => i !== indice))
  }

  function irPara(revisao: boolean) {
    flushSync(() => {
      setErro(null)
      setRevisando(revisao)
    })
    topo.current?.scrollIntoView({ block: "start" })
  }

  /** O servidor confere tudo de novo; aqui é só para avisar antes. */
  function revisar() {
    const semNome = dados.itens.findIndex((l) => !l.pessoaNome.trim())
    const semPeca = dados.itens.findIndex((l) => !l.variacaoId)
    const falta = !dados.congregacaoId
      ? "Escolha o setor e a congregação."
      : !dados.liderNome.trim()
        ? "Informe seu nome."
        : !dados.formaPagamento
          ? "Escolha a forma de pagamento."
          : semNome >= 0
            ? `Informe para quem é a linha ${semNome + 1}, ou remova a linha.`
            : semPeca >= 0
              ? `Escolha a peça da linha ${semPeca + 1}.`
              : maximoDePecas !== null && resumo.totalPecas > maximoDePecas
                ? `Esta campanha aceita até ${maximoDePecas} peças por pedido, e o seu tem ${resumo.totalPecas}.`
                : null
    if (falta) setErro(falta)
    else irPara(true)
  }

  function enviar() {
    const { formaPagamento } = dados
    if (!formaPagamento) return
    startTransition(async () => {
      setErro(null)
      try {
        const res = await enviarPedido({ ...dados, formaPagamento, slug, versao })
        if (res.ok && res.codigo) {
          aoEnviar(res.codigo, res.message ?? "Pedido enviado!")
          return
        }
        setErro(res.message ?? SEM_RESPOSTA)
        // O pedido pode ter sido aprovado ou a campanha fechada nesse meio-tempo.
        if (!res.semIdentidade) router.refresh()
      } catch {
        setErro(SEM_RESPOSTA)
      }
    })
  }

  const avisoDeErro = erro && (
    <p role="alert" className="text-sm font-medium text-destructive">
      {erro}
    </p>
  )
  const aviso = (
    <AvisoSaida ativo={JSON.stringify(dados) !== JSON.stringify(aoAbrir)} />
  )

  if (revisando) {
    return (
      <div ref={topo} className="space-y-5 rounded-2xl bg-white p-6">
        {aviso}
        <div>
          <h2 className="text-lg font-semibold text-neutral-900">
            Confira antes de enviar
          </h2>
          <p className="mt-1 text-sm text-neutral-700">
            O pedido ainda não foi enviado.
          </p>
        </div>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {[
            ["Nome", dados.liderNome],
            ["E-mail", email],
            ["Congregação", `${congregacao?.nome} (${setor?.nome})`],
            ["Telefone", dados.liderTelefone || "Não informado"],
            ["Pagamento pretendido", labelFormaPagamento(dados.formaPagamento)],
            ["Observações", dados.observacoes || "Nenhuma"],
          ].map(([rotulo, valor]) => (
            <div key={rotulo}>
              <dt className="text-neutral-600">{rotulo}</dt>
              <dd className="font-medium break-words text-neutral-900">{valor}</dd>
            </div>
          ))}
        </dl>
        <TabelaDePecas {...resumo} />
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-neutral-900">
            Ver para quem é cada peça
          </summary>
          <ul className="mt-2 divide-y divide-neutral-200">
            {dados.itens.map((l, i) => (
              <li key={chaves[i]} className="py-2 text-neutral-700">
                <strong className="text-neutral-900">{l.pessoaNome}</strong>:{" "}
                {pecas.find((p) => p.id === l.variacaoId)?.descricao},{" "}
                {l.quantidade} un.
              </li>
            ))}
          </ul>
        </details>
        <p className="text-sm text-neutral-700">
          O valor é uma estimativa com os preços de hoje. O pagamento é feito na
          entrega, com a equipe.
        </p>
        {avisoDeErro}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={pending}
            onClick={() => irPara(false)}
          >
            <ArrowLeft /> Voltar e corrigir
          </Button>
          <Button
            type="button"
            size="lg"
            disabled={pending}
            // Fica onde estava "Revisar pedido": clique duplo lá não pode enviar.
            onClick={(e) => {
              if (e.detail <= 1) enviar()
            }}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Send />}
            {versao === null ? "Enviar pedido" : "Enviar alteração"}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div ref={topo} className="space-y-6">
      {aviso}
      <section className="space-y-4 rounded-2xl bg-white p-6">
        <h2 className="text-base font-semibold text-neutral-900">
          1. Quem está pedindo
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="p-nome">Seu nome *</Label>
            <Input
              id="p-nome"
              maxLength={200}
              value={dados.liderNome}
              onChange={(e) => mudar({ liderNome: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-email">E-mail</Label>
            <Input id="p-email" value={email} readOnly aria-describedby="p-email-nota" />
            <p id="p-email-nota" className="text-xs text-neutral-600">
              Vem da sua conta Google. Para usar outro, troque de conta.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-setor">Setor *</Label>
            <NativeSelect
              id="p-setor"
              value={setorId}
              onChange={(e) => {
                setSetorId(e.target.value)
                mudar({ congregacaoId: "" })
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
            <Label htmlFor="p-congregacao">Congregação *</Label>
            <NativeSelect
              id="p-congregacao"
              value={dados.congregacaoId}
              disabled={!setorId}
              onChange={(e) => mudar({ congregacaoId: e.target.value })}
            >
              <option value="">
                {setorId ? "Escolha a congregação" : "Escolha o setor antes"}
              </option>
              {congregacoes
                .filter((c) => c.setorId === setorId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-telefone">Telefone (opcional)</Label>
            <Input
              id="p-telefone"
              type="tel"
              maxLength={30}
              placeholder="(00) 00000-0000"
              value={dados.liderTelefone}
              onChange={(e) => mudar({ liderTelefone: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="p-pagamento">Como pretende pagar *</Label>
            <NativeSelect
              id="p-pagamento"
              value={dados.formaPagamento}
              onChange={(e) =>
                mudar({ formaPagamento: e.target.value as Forma | "" })
              }
            >
              <option value="">Escolha a forma</option>
              {FORMAS_PAGAMENTO.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-6">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">2. Peças</h2>
          <p className="mt-1 text-sm text-neutral-700">
            Uma linha por pessoa, com o tamanho de cada uma. Enter no nome abre a
            próxima linha.
          </p>
        </div>

        <ul className="space-y-3">
          {dados.itens.map((linha, i) => {
            const chave = chaves[i]
            const peca = pecas.find((p) => p.id === linha.variacaoId)
            return (
              <li
                key={chave}
                className="grid gap-3 rounded-xl border border-neutral-200 p-3 sm:grid-cols-[1fr_1.3fr_5rem_2rem] sm:items-end"
              >
                <div className="space-y-1.5">
                  <Label htmlFor={`p-pessoa-${chave}`}>Para quem</Label>
                  <Input
                    id={`p-pessoa-${chave}`}
                    ref={(el) => {
                      if (el) nomes.current.set(chave, el)
                      else nomes.current.delete(chave)
                    }}
                    maxLength={120}
                    placeholder="Nome da pessoa"
                    value={linha.pessoaNome}
                    onChange={(e) => mudarLinha(i, { pessoaNome: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return
                      e.preventDefault()
                      const proxima = chaves[i + 1]
                      if (proxima === undefined) adicionarLinha()
                      else nomes.current.get(proxima)?.focus()
                    }}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={`p-peca-${chave}`}>Peça</Label>
                  <div className="flex items-center gap-2">
                    {peca?.imagemUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={peca.imagemUrl}
                        alt=""
                        className="size-9 shrink-0 rounded-md border border-neutral-200 object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <NativeSelect
                        id={`p-peca-${chave}`}
                        value={linha.variacaoId}
                        onChange={(e) =>
                          mudarLinha(i, { variacaoId: e.target.value })
                        }
                      >
                        <option value="">Escolha a peça</option>
                        {pecas.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.descricao} · {descreverPrecos(p)}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`p-qtd-${chave}`}>Quantidade</Label>
                  <InputNumero
                    id={`p-qtd-${chave}`}
                    min={1}
                    max={MAXIMO_POR_LINHA}
                    valor={linha.quantidade}
                    aoMudar={(quantidade) => mudarLinha(i, { quantidade })}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remover a linha ${i + 1}`}
                  disabled={dados.itens.length === 1}
                  onClick={() => removerLinha(i)}
                >
                  <Trash2 />
                </Button>
              </li>
            )
          })}
        </ul>
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={dados.itens.length >= MAXIMO_DE_LINHAS}
          onClick={adicionarLinha}
        >
          <Plus /> Adicionar pessoa
        </Button>
      </section>

      <section className="space-y-4 rounded-2xl bg-white p-6">
        <div className="space-y-2">
          <Label htmlFor="p-obs">Observações (opcional)</Label>
          <Textarea
            id="p-obs"
            rows={2}
            maxLength={1000}
            value={dados.observacoes}
            onChange={(e) => mudar({ observacoes: e.target.value })}
          />
        </div>
        {avisoDeErro}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {aoDesistir && (
            <Button type="button" variant="outline" size="lg" onClick={aoDesistir}>
              Desistir da alteração
            </Button>
          )}
          <Button type="button" size="lg" onClick={revisar}>
            Revisar pedido
          </Button>
        </div>
      </section>
    </div>
  )
}

function resumir(
  itens: Linha[],
  pecas: Opcoes["pecas"],
  emDinheiro: boolean
) {
  const quantidades = new Map<string, number>()
  for (const l of itens) {
    if (!l.variacaoId) continue
    quantidades.set(
      l.variacaoId,
      (quantidades.get(l.variacaoId) ?? 0) + l.quantidade
    )
  }
  // Na ordem das peças da campanha.
  const linhas = pecas.flatMap((p) => {
    const quantidade = quantidades.get(p.id)
    return quantidade
      ? [
          {
            descricao: p.descricao,
            quantidade,
            entregue: null,
            subtotal: quantidade * precoNaForma(p, emDinheiro),
          },
        ]
      : []
  })
  return {
    linhas,
    totalPecas: linhas.reduce((acc, l) => acc + l.quantidade, 0),
    total: linhas.reduce((acc, l) => acc + l.subtotal, 0),
  }
}
