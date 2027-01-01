"use client"

import { useMemo, useRef, useState, useTransition } from "react"
import { unstable_rethrow, useRouter } from "next/navigation"
import { toast } from "sonner"
import { AlertCircle, Loader2, Plus, Trash2, UserCheck } from "lucide-react"
import { AvisoSaida } from "@/components/aviso-saida"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputNumero } from "@/components/ui/input-numero"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { formatarCpf, limparCpf, validarCpf } from "@/lib/cpf"
import { gerarChaveIdempotencia } from "@/lib/chave-idempotencia"
import { formatarBRL, parseBRL } from "@/lib/money"
import { FORMAS_PAGAMENTO } from "@/lib/constantes"
import {
  descreverPrecos,
  precoNaCorrecao,
  precoNaForma,
  restanteNaForma,
  soEmDinheiro,
} from "@/lib/preco"
import { descreverVariacao } from "@/lib/produto"
import { buscarClientePorCpf } from "@/server/clientes"
import { criarVenda, editarVenda, type VendaPayload } from "@/server/vendas"

export type SetorOption = { id: string; nome: string }
export type CongregacaoOption = {
  id: string
  nome: string
  setorId: string
  lider: string
}
export type ProdutoOption = {
  id: string
  nome: string
  precoVenda: number
  precoDinheiro: number | null
  variacoes: {
    id: string
    cor: string
    tamanho: string
    disponivel: number
  }[]
}
export type EventoOption = { id: string; nome: string }

type Forma = VendaPayload["formaPagamento"]

type ItemInicial = {
  id: string
  variacaoId: string
  quantidade: number
  precoUnitario: number
}

type ItemForm = {
  chave: number // identidade da linha na tela
  produtoId: string
  variacaoId: string
  quantidade: number
  /** Como está gravado, na edição: enquanto a variação for a mesma, vale o preço da época. */
  gravado?: ItemInicial
}

const SEM_VALORES: Record<Forma, string> = { CARTAO: "", PIX: "", DINHEIRO: "" }

const emReais = (centavos: number) =>
  (centavos / 100).toFixed(2).replace(".", ",")

export type VendaInicial = {
  id: string
  cpf: string
  nome: string
  setorId: string
  congregacaoId: string
  liderNome: string
  eventoId: string
  formaPagamento: Forma
  pagamentos: { forma: Forma; valor: number }[]
  observacoes: string
  itens: ItemInicial[]
}

function Secao({
  titulo,
  descricao,
  tour,
  children,
}: {
  titulo: string
  descricao?: string
  tour?: string
  children: React.ReactNode
}) {
  return (
    <section data-tour={tour} className="card-surface p-5">
      <div className="mb-4">
        <h2 className="font-semibold text-texto-forte">{titulo}</h2>
        {descricao && (
          <p className="mt-0.5 text-xs text-texto-tenue">{descricao}</p>
        )}
      </div>
      {children}
    </section>
  )
}

export function VendaForm({
  setores,
  congregacoes,
  produtos,
  eventos,
  vendaInicial,
}: {
  setores: SetorOption[]
  congregacoes: CongregacaoOption[]
  produtos: ProdutoOption[]
  eventos: EventoOption[]
  vendaInicial?: VendaInicial
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [buscandoCpf, setBuscandoCpf] = useState(false)
  const [recorrente, setRecorrente] = useState(false)

  const [cpf, setCpf] = useState(
    vendaInicial?.cpf ? formatarCpf(vendaInicial.cpf) : ""
  )
  const [nome, setNome] = useState(vendaInicial?.nome ?? "")
  const [setorId, setSetorId] = useState(vendaInicial?.setorId ?? "")
  const [congregacaoId, setCongregacaoId] = useState(
    vendaInicial?.congregacaoId ?? ""
  )
  const [lider, setLider] = useState(vendaInicial?.liderNome ?? "")
  const [eventoId, setEventoId] = useState(vendaInicial?.eventoId ?? "")
  const [formaPagamento, setFormaPagamento] = useState<Forma | "">(
    vendaInicial?.formaPagamento ?? ""
  )
  const [dividir, setDividir] = useState(
    (vendaInicial?.pagamentos.length ?? 0) > 1
  )
  const [valores, setValores] = useState(() => {
    const iniciais = { ...SEM_VALORES }
    if (!vendaInicial || vendaInicial.pagamentos.length < 2) return iniciais
    for (const { value } of FORMAS_PAGAMENTO) {
      const soma = vendaInicial.pagamentos
        .filter((p) => p.forma === value)
        .reduce((acc, p) => acc + p.valor, 0)
      if (soma > 0) iniciais[value] = emReais(soma)
    }
    return iniciais
  })
  const [recebido, setRecebido] = useState("")
  const [observacoes, setObservacoes] = useState(vendaInicial?.observacoes ?? "")

  // Reconstrói produto+variação a partir dos itens salvos.
  const [itens, setItens] = useState<ItemForm[]>(() => {
    if (!vendaInicial) {
      return [{ chave: 0, produtoId: "", variacaoId: "", quantidade: 1 }]
    }
    return vendaInicial.itens.map((i, chave) => ({
      chave,
      gravado: i,
      produtoId:
        produtos.find((p) => p.variacoes.some((v) => v.id === i.variacaoId))
          ?.id ?? "",
      variacaoId: i.variacaoId,
      quantidade: i.quantidade,
    }))
  })

  const [aRemover, setARemover] = useState<number | null>(null)
  // Uma por formulário aberto: tocar duas vezes no botão, ou tentar de novo
  // depois de uma queda da conexão, não registra a venda duas vezes.
  const [chaveIdempotencia] = useState(gerarChaveIdempotencia)
  const enviando = useRef(false)

  const congregacoesDoSetor = useMemo(
    () => congregacoes.filter((c) => c.setorId === setorId),
    [congregacoes, setorId]
  )

  function variacaoDe(item: ItemForm) {
    const produto = produtos.find((p) => p.id === item.produtoId)
    return produto?.variacoes.find((v) => v.id === item.variacaoId)
  }

  const divisao = FORMAS_PAGAMENTO.map(({ value }) => ({
    forma: value,
    valor: parseBRL(valores[value]) ?? 0,
  })).filter((p) => p.valor > 0)
  const noDinheiro = dividir
    ? soEmDinheiro(divisao)
    : formaPagamento === "DINHEIRO"

  /** Preço da época para o que já estava na venda; o atual para o resto. */
  function precoDe(item: ItemForm, emDinheiro = noDinheiro): number | null {
    const produto = produtos.find((p) => p.id === item.produtoId)
    if (!item.variacaoId || !produto) return null
    if (item.gravado?.variacaoId === item.variacaoId) {
      return precoNaCorrecao(
        item.gravado.precoUnitario,
        produto,
        soEmDinheiro(vendaInicial?.pagamentos ?? []),
        emDinheiro
      )
    }
    return precoNaForma(produto, emDinheiro)
  }

  /** Quanto o formulário inteiro pede da variação, somando linhas repetidas. */
  function pedidoDa(variacaoId: string) {
    return itens
      .filter((i) => i.variacaoId === variacaoId)
      .reduce((acc, i) => acc + i.quantidade, 0)
  }

  const totalNaForma = (emDinheiro: boolean) =>
    itens.reduce(
      (acc, item) => acc + (precoDe(item, emDinheiro) ?? 0) * item.quantidade,
      0
    )
  const total = totalNaForma(noDinheiro)
  const pecas = itens.reduce(
    (acc, i) => acc + (i.variacaoId ? i.quantidade : 0),
    0
  )

  const pagamentos: { forma: Forma; valor: number }[] = dividir
    ? divisao
    : formaPagamento
      ? [{ forma: formaPagamento, valor: total }]
      : []
  const somaPagamentos = pagamentos.reduce((acc, p) => acc + p.valor, 0)
  const diferenca = total - somaPagamentos

  // Troco é só apoio de quem está no caixa: nada disso é gravado.
  const emDinheiro = pagamentos.find((p) => p.forma === "DINHEIRO")?.valor ?? 0
  const valorRecebido = parseBRL(recebido)
  const troco =
    emDinheiro > 0 && valorRecebido !== null ? valorRecebido - emDinheiro : null

  const cpfPreenchido = cpf.replace(/\D/g, "").length > 0
  const cpfValido = !cpfPreenchido || validarCpf(cpf)

  /** O que ainda impede de registrar; vazio quando está tudo certo. */
  function pendencia(): string {
    if (!nome.trim()) return "Informe o nome do cliente."
    if (!cpfValido) return "Corrija ou apague o CPF."
    if (itens.some((i) => i.produtoId && !i.variacaoId)) {
      return "Escolha a variação de cada produto."
    }
    if (!itens.some((i) => i.variacaoId)) return "Adicione pelo menos um produto."
    if (
      itens.some((i) => {
        const v = variacaoDe(i)
        return v && pedidoDa(v.id) > v.disponivel
      })
    ) {
      return "Há produto acima do disponível em estoque."
    }
    if (pagamentos.length === 0) return "Escolha a forma de pagamento."
    if (diferenca > 0) {
      return `Faltam ${formatarBRL(diferenca)} nos pagamentos.`
    }
    if (diferenca < 0) {
      return `Os pagamentos passam ${formatarBRL(-diferenca)} do total.`
    }
    if (troco !== null && troco < 0) {
      return "O valor recebido é menor que a parte em dinheiro."
    }
    return ""
  }
  const falta = pendencia()

  const preenchido = JSON.stringify([
    cpf,
    nome,
    setorId,
    congregacaoId,
    lider,
    eventoId,
    formaPagamento,
    dividir,
    valores,
    recebido,
    observacoes,
    itens.map((i) => [i.produtoId, i.variacaoId, i.quantidade]),
  ])
  const [aoAbrir] = useState(preenchido)

  async function aoConcluirCpf(valor: string) {
    if (!validarCpf(valor)) return
    setBuscandoCpf(true)
    try {
      const cliente = await buscarClientePorCpf(valor)
      if (cliente) {
        setRecorrente(true)
        setNome(cliente.nome)
        if (cliente.setorId) setSetorId(cliente.setorId)
        if (cliente.congregacaoId) setCongregacaoId(cliente.congregacaoId)
        if (cliente.lider) setLider(cliente.lider)
        toast.success("Cliente recorrente — dados preenchidos.")
      } else {
        setRecorrente(false)
      }
    } finally {
      setBuscandoCpf(false)
    }
  }

  function selecionarSetor(id: string) {
    setSetorId(id)
    setCongregacaoId("")
    setLider("")
  }

  function selecionarCongregacao(id: string) {
    setCongregacaoId(id)
    const c = congregacoes.find((x) => x.id === id)
    if (c) setLider(c.lider)
  }

  function atualizarItem(chave: number, patch: Partial<ItemForm>) {
    setItens((prev) =>
      prev.map((item) => (item.chave === chave ? { ...item, ...patch } : item))
    )
  }

  function selecionarProduto(chave: number, produtoId: string) {
    const variacoes = produtos.find((p) => p.id === produtoId)?.variacoes ?? []
    // Água, livro, pulseira: só há uma variação, não há o que escolher.
    const unica = variacoes.length === 1 && variacoes[0].disponivel > 0
    atualizarItem(chave, {
      produtoId,
      variacaoId: unica ? variacoes[0].id : "",
    })
  }

  function removerItem(chave: number) {
    setItens((prev) => prev.filter((i) => i.chave !== chave))
    setARemover(null)
  }

  /** Preenche a forma escolhida com tudo que ainda falta. */
  function preencherRestante(forma: Forma) {
    const restante = restanteNaForma(forma, divisao, totalNaForma)
    if (restante <= 0) return
    setValores((prev) => ({ ...prev, [forma]: emReais(restante) }))
  }

  function enviar() {
    if (falta || enviando.current) return
    enviando.current = true

    const payload: VendaPayload = {
      chaveIdempotencia,
      nome: nome.trim(),
      cpf: cpfPreenchido ? limparCpf(cpf) : undefined,
      congregacaoId: congregacaoId || undefined,
      liderNome: lider.trim() || undefined,
      eventoId: eventoId || undefined,
      formaPagamento: pagamentos[0].forma,
      pagamentos,
      observacoes: observacoes.trim() || undefined,
      itens: itens
        .filter((i) => i.variacaoId)
        .map((i) => ({
          id: i.gravado?.id,
          variacaoId: i.variacaoId,
          quantidade: i.quantidade,
        })),
    }

    startTransition(async () => {
      try {
        const res = vendaInicial
          ? await editarVenda(vendaInicial.id, payload)
          : await criarVenda(payload)
        if (res.ok) {
          if (res.repetida) toast.info(res.message)
          else toast.success(res.message)
          router.push("/vendas")
        } else {
          toast.error(res.message)
          enviando.current = false
        }
      } catch (e) {
        unstable_rethrow(e) // sessão vencida: o Next leva ao login
        enviando.current = false
        toast.error(
          vendaInicial
            ? "Sem resposta do servidor. Confira a conexão e tente de novo."
            : "Sem resposta do servidor. Confira a conexão e tente de novo: a venda não será duplicada."
        )
      }
    })
  }

  return (
    <div className="space-y-4">
      <AvisoSaida ativo={preenchido !== aoAbrir} />
      <Secao
        titulo="Cliente"
        descricao="Só o nome é obrigatório — CPF, setor e congregação são opcionais"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="v-nome">
              Nome completo <span className="text-destructive">*</span>
            </Label>
            <Input
              id="v-nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome do cliente"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="v-cpf" className="flex items-center gap-2">
              CPF
              {recorrente && (
                <span className="flex items-center gap-1 text-xs font-normal text-texto-fraco">
                  <UserCheck className="size-3.5" /> recorrente
                </span>
              )}
            </Label>
            <div className="relative">
              <Input
                id="v-cpf"
                inputMode="numeric"
                placeholder="opcional"
                value={cpf}
                onChange={(e) => {
                  const formatado = formatarCpf(e.target.value)
                  setCpf(formatado)
                  aoConcluirCpf(formatado)
                }}
                aria-invalid={!cpfValido}
              />
              {buscandoCpf && (
                <Loader2 className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-texto-tenue" />
              )}
            </div>
            {!cpfValido && (
              <p className="text-sm text-destructive">CPF inválido.</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="v-setor">Setor da congregação</Label>
            <NativeSelect
              id="v-setor"
              value={setorId}
              onChange={(e) => selecionarSetor(e.target.value)}
            >
              <option value="">Não informar</option>
              {setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-2">
            <Label htmlFor="v-cong">Congregação</Label>
            <NativeSelect
              id="v-cong"
              value={congregacaoId}
              onChange={(e) => selecionarCongregacao(e.target.value)}
              disabled={!setorId}
            >
              <option value="">
                {setorId ? "Não informar" : "Escolha o setor antes"}
              </option>
              {congregacoesDoSetor.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </NativeSelect>
            {setorId && !congregacaoId && (
              <p className="text-xs text-texto-fraco">
                Sem a congregação, o setor não fica gravado na venda.
              </p>
            )}
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="v-lider">Líder de jovens</Label>
            <Input
              id="v-lider"
              value={lider}
              onChange={(e) => setLider(e.target.value)}
              placeholder="Preenchido pela congregação; pode editar"
            />
          </div>
        </div>
      </Secao>

      <Secao
        tour="venda-produtos"
        titulo="Produtos"
        descricao="Escolha o produto e depois a variação — o saldo é conferido na hora"
      >
        <div className="space-y-3">
          {itens.map((item, index) => {
            const produto = produtos.find((p) => p.id === item.produtoId)
            const variacao = variacaoDe(item)
            const semEstoque =
              variacao && pedidoDa(variacao.id) > variacao.disponivel
            const esgotado =
              produto && produto.variacoes.every((v) => v.disponivel <= 0)
            const preco = precoDe(item)
            const campo = `v-item-${item.chave}`

            return (
              <div
                key={item.chave}
                className="space-y-3 rounded-xl border border-linha p-3"
              >
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_5.5rem]">
                  <div className="col-span-2 space-y-2 sm:col-span-1">
                    <Label htmlFor={`${campo}-produto`}>
                      Produto <span className="text-destructive">*</span>
                    </Label>
                    <NativeSelect
                      id={`${campo}-produto`}
                      value={item.produtoId}
                      onChange={(e) =>
                        selecionarProduto(item.chave, e.target.value)
                      }
                    >
                      <option value="" disabled>
                        Selecione o produto
                      </option>
                      {produtos.map((p) => {
                        const saldo = p.variacoes.reduce(
                          (a, v) => a + v.disponivel,
                          0
                        )
                        return (
                          <option key={p.id} value={p.id} disabled={saldo <= 0}>
                            {p.nome}
                            {saldo <= 0 ? " (esgotado)" : ""}
                          </option>
                        )
                      })}
                    </NativeSelect>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor={`${campo}-variacao`}>
                      Variação <span className="text-destructive">*</span>
                    </Label>
                    <NativeSelect
                      id={`${campo}-variacao`}
                      value={item.variacaoId}
                      onChange={(e) =>
                        atualizarItem(item.chave, { variacaoId: e.target.value })
                      }
                      disabled={!item.produtoId}
                    >
                      <option value="" disabled>
                        {item.produtoId ? "Selecione" : "Escolha o produto"}
                      </option>
                      {produto?.variacoes.map((v) => (
                        <option
                          key={v.id}
                          value={v.id}
                          disabled={v.disponivel <= 0}
                        >
                          {descreverVariacao(v)}
                          {v.disponivel <= 0
                            ? " (indisponível)"
                            : ` (${v.disponivel})`}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor={`${campo}-qtd`}>Quantidade</Label>
                    <InputNumero
                      id={`${campo}-qtd`}
                      min={1}
                      valor={item.quantidade}
                      aoMudar={(n) =>
                        atualizarItem(item.chave, { quantidade: n })
                      }
                      aria-invalid={semEstoque}
                      className="h-9"
                    />
                  </div>
                </div>

                <div className="flex items-end justify-between gap-2">
                  <dl className="grid min-w-0 flex-1 grid-cols-[1.4fr_1fr_1.2fr] gap-2 text-sm">
                    <div>
                      <dt className="text-xs text-texto-fraco">Preço unitário</dt>
                      <dd className="font-medium text-texto-forte">
                        {formatarBRL(preco)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-texto-fraco">Disponível</dt>
                      <dd className="font-medium text-texto-forte">
                        {variacao?.disponivel ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-texto-fraco">Subtotal</dt>
                      <dd className="font-semibold text-texto-forte">
                        {formatarBRL(preco === null ? null : preco * item.quantidade)}
                      </dd>
                    </div>
                  </dl>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remover produto ${index + 1}`}
                    className="text-texto-fraco"
                    disabled={itens.length === 1}
                    onClick={() =>
                      item.produtoId
                        ? setARemover(item.chave)
                        : removerItem(item.chave)
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>

                {produto &&
                  preco !== null &&
                  (preco !== precoNaForma(produto, noDinheiro) ? (
                    <p className="text-xs text-texto-fraco">
                      Preço da época da venda. O atual é{" "}
                      {formatarBRL(precoNaForma(produto, noDinheiro))}.
                    </p>
                  ) : (
                    produto.precoDinheiro !== null && (
                      <p className="text-xs text-texto-fraco">
                        {descreverPrecos(produto)}. Vale o da forma de pagamento
                        escolhida.
                      </p>
                    )
                  ))}
                {esgotado && (
                  <p className="flex items-center gap-1.5 text-sm text-destructive">
                    <AlertCircle className="size-3.5 shrink-0" />
                    Este produto está indisponível em estoque.
                  </p>
                )}
                {semEstoque && !esgotado && (
                  <p className="flex items-center gap-1.5 text-sm text-destructive">
                    <AlertCircle className="size-3.5 shrink-0" />
                    Acima do estoque: há {variacao.disponivel} e a venda pede{" "}
                    {pedidoDa(variacao.id)}.
                  </p>
                )}
              </div>
            )
          })}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setItens((prev) => [
                ...prev,
                {
                  chave: Math.max(...prev.map((i) => i.chave)) + 1,
                  produtoId: "",
                  variacaoId: "",
                  quantidade: 1,
                },
              ])
            }
          >
            <Plus className="size-4" /> Adicionar produto
          </Button>
        </div>
      </Secao>

      <Secao titulo="Pagamento e evento">
        <div className="space-y-4">
          <div
            role="group"
            aria-labelledby="v-pagamento"
            className="space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p id="v-pagamento" className="text-sm leading-none font-medium">
                {dividir ? "Quanto em cada forma" : "Forma de pagamento"}{" "}
                <span className="text-destructive">*</span>
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDividir((d) => !d)}
              >
                {dividir ? "Usar uma forma só" : "Dividir pagamento"}
              </Button>
            </div>

            {dividir ? (
              <>
                {FORMAS_PAGAMENTO.map((f) => (
                  <div key={f.value} className="flex items-center gap-2">
                    <Label
                      htmlFor={`v-valor-${f.value}`}
                      className="w-20 shrink-0"
                    >
                      {f.label}
                    </Label>
                    <Input
                      id={`v-valor-${f.value}`}
                      inputMode="decimal"
                      placeholder="R$ 0,00"
                      value={valores[f.value]}
                      onChange={(e) =>
                        setValores((prev) => ({
                          ...prev,
                          [f.value]: e.target.value,
                        }))
                      }
                      className="h-9"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      aria-label={`Colocar o restante em ${f.label}`}
                      onClick={() => preencherRestante(f.value)}
                    >
                      Restante
                    </Button>
                  </div>
                ))}
                {total > 0 && diferenca !== 0 && (
                  <p className="text-sm text-destructive">
                    {diferenca > 0
                      ? `Faltam ${formatarBRL(diferenca)} para fechar o total.`
                      : `Os pagamentos passam ${formatarBRL(-diferenca)} do total.`}
                  </p>
                )}
              </>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {FORMAS_PAGAMENTO.map((f) => (
                  <Button
                    key={f.value}
                    type="button"
                    variant={formaPagamento === f.value ? "default" : "outline"}
                    aria-pressed={formaPagamento === f.value}
                    onClick={() => setFormaPagamento(f.value)}
                    className="h-11 rounded-xl"
                  >
                    {f.label}
                  </Button>
                ))}
              </div>
            )}
          </div>

          {emDinheiro > 0 && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="v-recebido">Valor recebido</Label>
                <Input
                  id="v-recebido"
                  inputMode="decimal"
                  placeholder="R$ 0,00"
                  value={recebido}
                  onChange={(e) => setRecebido(e.target.value)}
                  aria-invalid={troco !== null && troco < 0}
                  aria-describedby="v-recebido-ajuda"
                  className="h-9"
                />
                <p id="v-recebido-ajuda" className="text-xs text-texto-fraco">
                  {troco !== null && troco < 0
                    ? `Faltam ${formatarBRL(-troco)} dos ${formatarBRL(emDinheiro)} em dinheiro.`
                    : "Opcional. Serve só para calcular o troco."}
                </p>
              </div>
              <div className="space-y-2" aria-live="polite">
                <p className="text-sm leading-none font-medium">Troco</p>
                <p className="text-2xl font-bold">
                  {formatarBRL(troco !== null && troco >= 0 ? troco : null)}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="v-evento">Evento</Label>
            <NativeSelect
              id="v-evento"
              value={eventoId}
              onChange={(e) => setEventoId(e.target.value)}
            >
              <option value="">Venda avulsa (sem evento)</option>
              {eventos.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.nome}
                </option>
              ))}
            </NativeSelect>
            {eventos.length === 0 && (
              <p className="text-xs text-texto-fraco">
                Não há evento planejado ou ativo no momento.
              </p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="v-obs">Observações</Label>
            <Textarea
              id="v-obs"
              rows={2}
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
            />
          </div>
        </div>
      </Secao>

      <div className="card-surface sticky bottom-0 z-10 p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Total</p>
            <p className="text-2xl font-bold">{formatarBRL(total)}</p>
            <p className="text-xs text-texto-fraco">
              {pecas} {pecas === 1 ? "peça" : "peças"}
            </p>
          </div>
          <Button
            size="lg"
            onClick={enviar}
            disabled={pending || falta !== ""}
            className="rounded-xl sm:min-w-40"
          >
            {pending && <Loader2 className="animate-spin" />}
            {vendaInicial ? "Salvar alterações" : "Confirmar venda"}
          </Button>
        </div>
        {falta && <p className="mt-2 text-xs text-texto-fraco">{falta}</p>}
      </div>

      <AlertDialog
        open={aRemover !== null}
        onOpenChange={(aberto) => !aberto && setARemover(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover este produto?</AlertDialogTitle>
            <AlertDialogDescription>
              A linha sai da venda com a variação e a quantidade escolhidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => aRemover !== null && removerItem(aRemover)}
            >
              Remover
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
