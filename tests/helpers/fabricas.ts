import type { PapelUsuario, Prisma } from "@prisma/client"
import { hash } from "bcryptjs"
import { db } from "@/lib/db"

// Todos os dados são fictícios e levam o prefixo TESTE.
let sequencia = 0
const proximo = () => ++sequencia

/** CPF fictício com dígitos verificadores válidos (somente dígitos). */
export function gerarCpf(numero = proximo()): string {
  const digito = (base: string) => {
    const soma = [...base].reduce(
      (acc, ch, i) => acc + Number(ch) * (base.length + 1 - i),
      0
    )
    return String(((soma * 10) % 11) % 10)
  }
  const base = String(numero).padStart(9, "0")
  const dv1 = digito(base)
  return base + dv1 + digito(base + dv1)
}

/** Sem `senha`, o usuário existe mas não consegue fazer login. */
export async function criarUsuario({
  senha,
  ...dados
}: {
  papel?: PapelUsuario
  ativo?: boolean
  versaoSessao?: number
  deveTrocarSenha?: boolean
  senha?: string
} = {}) {
  const n = proximo()
  return db.usuario.create({
    data: {
      ...dados,
      nome: `TESTE Usuário ${n}`,
      email: `teste-usuario-${n}@example.test`,
      senhaHash: senha ? await hash(senha, 4) : "TESTE-hash-que-nao-autentica",
    },
  })
}

export async function criarSetor() {
  return db.setor.create({ data: { nome: `TESTE Setor ${proximo()}` } })
}

export async function criarCongregacao(setorId?: string) {
  const n = proximo()
  return db.congregacao.create({
    data: {
      nome: `TESTE Congregação ${n}`,
      lider: `TESTE Líder ${n}`,
      setorId: setorId ?? (await criarSetor()).id,
    },
  })
}

export async function criarModelo() {
  return db.modelo.create({ data: { nome: `TESTE Modelo ${proximo()}` } })
}

type NovaVariacao = { cor: string; tamanho: string; quantidade: number }

/**
 * Produto de vestuário com variações e estoque inicial, gravado como o
 * `criarProduto` de src/server/produtos.ts: cache na variação + ENTRADA.
 * As variações voltam na ordem em que foram pedidas.
 */
export async function criarProduto(opcoes: {
  usuarioId: string
  variacoes: NovaVariacao[]
  modeloId?: string
  precoVenda?: number // centavos
  custoReferencia?: number | null // centavos
}) {
  const {
    usuarioId,
    variacoes,
    precoVenda = 5000,
    custoReferencia = 2000,
  } = opcoes
  const modeloId = opcoes.modeloId ?? (await criarModelo()).id

  return db.$transaction(async (tx) => {
    const produto = await tx.produto.create({
      data: {
        nome: `TESTE Camiseta ${proximo()}`,
        categoria: "VESTUARIO",
        modeloId,
        precoVenda,
        custoReferencia,
      },
    })
    const criadas = []
    for (const { cor, tamanho, quantidade } of variacoes) {
      const variacao = await tx.variacao.create({
        data: { produtoId: produto.id, cor, tamanho, estoqueAtual: quantidade },
      })
      if (quantidade > 0) {
        await tx.movimentacaoEstoque.create({
          data: {
            variacaoId: variacao.id,
            tipo: "ENTRADA",
            origem: "ESTOQUE_INICIAL",
            quantidade,
            custoUnitario: custoReferencia,
            observacao: "Quantidade inicial do cadastro",
            usuarioId,
          },
        })
      }
      criadas.push(variacao)
    }
    return { ...produto, variacoes: criadas }
  })
}

/** `variacaoIds`: peças liberadas no link público do evento. */
export async function criarEvento(
  variacaoIds: string[] = [],
  dados: Partial<Prisma.EventoUncheckedCreateInput> = {}
) {
  const n = proximo()
  return db.evento.create({
    data: {
      nome: `TESTE Evento ${n}`,
      slug: `teste-evento-${n}`,
      dataInicio: new Date("2030-01-15T12:00:00Z"),
      ...dados,
      produtos: { create: variacaoIds.map((variacaoId) => ({ variacaoId })) },
    },
  })
}
