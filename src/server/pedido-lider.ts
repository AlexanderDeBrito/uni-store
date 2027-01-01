"use server"

import { randomBytes } from "node:crypto"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import type { Prisma } from "@prisma/client"
import { db } from "@/lib/db"
import { situacaoDaCampanha } from "@/lib/campanha"
import { enfileirarEmail, enviarDepois } from "@/lib/email"
import { MUITOS_ENVIOS, mensagemPublica } from "@/lib/envio-publico"
import { ErroDeNegocio } from "@/lib/erros"
import { descreverItem } from "@/lib/estoque-preso"
import {
  chavesPublicasDoGoogle,
  clienteGoogle,
  conferirTokenGoogle,
  consumirNonce,
  esquecerLider,
  gravarLider,
  gravarNonce,
  identificacaoDisponivel,
  lerLider,
  liderDeTeste,
  loginSimuladoAtivo,
  type Lider,
} from "@/lib/lider-identidade"
import {
  LIMITE_ENVIO_PUBLICO,
  LIMITE_PUBLICO_IP,
  chaveLimite,
  consumirTentativa,
  devolverTentativa,
  limparTentativasAntigas,
  obterIp,
} from "@/lib/limite-tentativas"
import {
  MAXIMO_DE_LINHAS,
  MAXIMO_POR_LINHA,
  descreverAlteracoes,
  motivoDaTrava,
} from "@/lib/pedido-lider"
import { precoNaForma } from "@/lib/preco"
import { gerarProtocolo, registrarHistorico } from "@/lib/solicitacoes"
import { umaLinha } from "@/lib/texto"
import type { ActionState } from "./action-state"

/**
 * Actions da área pública do pedido do líder. Quem chama é gente de fora: a
 * identidade vem só do cookie conferido no servidor, e o pedido é sempre o de
 * (campanha, conta Google), nunca um id mandado pelo navegador.
 */

const INDISPONIVEL = "Pedidos indisponíveis no momento."
const NAO_CONFERIU =
  "Não foi possível confirmar a sua conta Google. Tente novamente."

/** Gera o nonce que o Google vai devolver dentro do token. */
export async function prepararLogin(): Promise<{ nonce: string | null }> {
  if (!clienteGoogle()) return { nonce: null }
  return { nonce: await gravarNonce() }
}

/** Recebe o token do botão do Google e, se ele conferir, grava quem é o líder. */
export async function entrarComGoogle(credencial: string): Promise<ActionState> {
  const clientId = clienteGoogle()
  if (!clientId) return { ok: false, message: INDISPONIVEL }

  const chaveIp = chaveLimite("pre-login", obterIp(await headers()))
  if (!(await consumirTentativa(chaveIp, LIMITE_PUBLICO_IP))) {
    return { ok: false, message: MUITOS_ENVIOS }
  }
  const nonce = await consumirNonce()
  if (typeof credencial !== "string" || credencial.length > 8192 || !nonce) {
    return { ok: false, message: NAO_CONFERIU }
  }

  let lider: Lider
  try {
    lider = await conferirTokenGoogle(credencial, {
      clientId,
      nonce,
      chaves: chavesPublicasDoGoogle(),
    })
  } catch (e) {
    // Só o motivo: o token e o e-mail não vão para o log.
    console.error("[entrarComGoogle]", (e as { code?: string }).code ?? "recusado")
    return { ok: false, message: NAO_CONFERIU }
  }
  await gravarLider(lider)
  await devolverTentativa(chaveIp, LIMITE_PUBLICO_IP)
  await limparTentativasAntigas()
  return { ok: true }
}

/** Entra sem Google, só em desenvolvimento. Em produção recusa sempre. */
export async function entrarComoLiderDeTeste(numero: number): Promise<ActionState> {
  if (process.env.NODE_ENV === "production" || !loginSimuladoAtivo()) {
    return { ok: false, message: INDISPONIVEL }
  }
  await gravarLider(liderDeTeste(numero === 2 ? 2 : 1))
  return { ok: true }
}

export async function sairDoPedido(): Promise<void> {
  await esquecerLider()
}

const opcional = (maximo: number, mensagem: string) =>
  z
    .string()
    .trim()
    .max(maximo, mensagem)
    .transform((v) => v || null)

const pedidoSchema = z.strictObject({
  slug: z.string().min(1).max(200),
  /** Alterações que a tela conhecia; null = pedido novo. */
  versao: z.number().int().nonnegative().nullable(),
  congregacaoId: z.string().min(1, "Escolha a congregação").max(50),
  liderNome: z
    .string()
    .max(200, "Nome longo demais")
    .transform(umaLinha)
    .pipe(z.string().min(1, "Informe seu nome")),
  liderTelefone: opcional(30, "Telefone longo demais"),
  formaPagamento: z.enum(["CARTAO", "PIX", "DINHEIRO"], {
    message: "Escolha a forma de pagamento",
  }),
  observacoes: opcional(1000, "Observação longa demais"),
  itens: z
    .array(
      z.strictObject({
        pessoaNome: z
          .string()
          .max(120, "Nome de pessoa longo demais")
          .transform(umaLinha)
          .pipe(z.string().min(1, "Informe o nome em cada linha")),
        variacaoId: z.string().min(1, "Escolha a peça de cada linha").max(50),
        quantidade: z
          .number({ message: "Informe a quantidade" })
          .int("Quantidade deve ser um número inteiro")
          .min(1, "Quantidade deve ser maior que zero")
          .max(MAXIMO_POR_LINHA, `No máximo ${MAXIMO_POR_LINHA} por linha`),
      })
    )
    .min(1, "Adicione pelo menos uma peça")
    .max(MAXIMO_DE_LINHAS, `No máximo ${MAXIMO_DE_LINHAS} linhas por pedido`),
})

export type PedidoDoLiderPayload = z.input<typeof pedidoSchema>
export type PedidoDoLiderResult = ActionState & {
  codigo?: string
  /** O líder precisa se identificar de novo. */
  semIdentidade?: boolean
}
type Dados = z.output<typeof pedidoSchema>

/** Cria o pedido da conta na campanha ou altera o que ela já tem. */
export async function enviarPedido(
  payload: PedidoDoLiderPayload
): Promise<PedidoDoLiderResult> {
  if (!identificacaoDisponivel()) return { ok: false, message: INDISPONIVEL }
  const lider = await lerLider()
  if (!lider) {
    return {
      ok: false,
      semIdentidade: true,
      message:
        "Sua identificação venceu. Abra este link em outra aba, entre com a mesma conta Google e volte aqui para enviar: o que você preencheu continua nesta tela.",
    }
  }

  const parsed = pedidoSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const dados = parsed.data

  const porIp = chaveLimite("pedido-ip", obterIp(await headers()))
  const porConta = chaveLimite("pedido", lider.sub, dados.slug)
  if (
    !(await consumirTentativa(porIp, LIMITE_PUBLICO_IP)) ||
    !(await consumirTentativa(porConta, LIMITE_ENVIO_PUBLICO))
  ) {
    return { ok: false, message: MUITOS_ENVIOS }
  }

  try {
    const res = await gravar(lider, dados)
    enviarDepois([res.emailId])
    revalidatePath(`/solicitacao/${dados.slug}`)
    revalidatePath("/solicitacoes")
    return { ok: true, message: res.mensagem, codigo: res.codigo }
  } catch (e) {
    // Dois envios ao mesmo tempo: o outro gravou primeiro, e o pedido é dele.
    if ((e as { code?: string }).code === "P2002") {
      const existente = await db.solicitacao.findFirst({
        where: { googleSub: lider.sub, evento: { slug: dados.slug } },
        select: { codigo: true },
      })
      if (existente) {
        revalidatePath(`/solicitacao/${dados.slug}`)
        return { ok: true, message: JA_REGISTRADO, codigo: existente.codigo }
      }
    }
    return { ok: false, message: mensagemPublica(e, "enviarPedido") }
  }
}

const JA_REGISTRADO =
  "Você já tem um pedido nesta campanha, e ele está logo abaixo. Nada foi duplicado."

type Gravado = { codigo: string; emailId: string | null; mensagem: string }

async function gravar(lider: Lider, dados: Dados): Promise<Gravado> {
  return db.$transaction(async (tx) => {
    const evento = await tx.evento.findUnique({
      where: { slug: dados.slug },
      include: {
        produtos: {
          where: { variacaoId: { in: dados.itens.map((i) => i.variacaoId) } },
          include: { variacao: { include: { produto: true } } },
        },
      },
    })
    const campanha = situacaoDaCampanha(evento)

    // Trava o pedido da conta, se houver: alterações e a aprovação da equipe
    // entram em fila.
    if (evento) {
      await tx.$queryRaw`
        SELECT "id" FROM "Solicitacao"
        WHERE "eventoId" = ${evento.id} AND "googleSub" = ${lider.sub}
        FOR UPDATE
      `
    }
    const atual =
      evento &&
      (await tx.solicitacao.findUnique({
        where: {
          eventoId_googleSub: { eventoId: evento.id, googleSub: lider.sub },
        },
        include: {
          congregacao: { select: { nome: true } },
          itens: { include: { variacao: { include: { produto: true } } } },
        },
      }))
    if (atual) {
      // Pedido novo mandado de novo (duplo clique, outra aba): fica o gravado.
      if (dados.versao === null) {
        return { codigo: atual.codigo, emailId: null, mensagem: JA_REGISTRADO }
      }
      const trava = motivoDaTrava(atual, campanha)
      if (trava) throw new ErroDeNegocio(trava)
    }
    if (!campanha.aberta) throw new ErroDeNegocio(campanha.texto)
    if (!evento) throw new ErroDeNegocio(INDISPONIVEL)
    if (!atual && dados.versao !== null) {
      throw new ErroDeNegocio("Seu pedido não foi encontrado. Recarregue a página.")
    }

    const congregacao = await tx.congregacao.findFirst({
      where: { id: dados.congregacaoId, ativo: true, setor: { ativo: true } },
      select: { nome: true },
    })
    if (!congregacao) throw new ErroDeNegocio("Congregação não encontrada.")

    const pecas = new Map(evento.produtos.map((p) => [p.variacaoId, p.variacao]))
    const itens = dados.itens.map((i) => {
      const peca = pecas.get(i.variacaoId)
      if (!peca) {
        throw new ErroDeNegocio("Há uma peça que não pertence a esta campanha.")
      }
      if (!peca.produto.ativo) {
        throw new ErroDeNegocio(`${descreverItem(peca)} não está mais disponível.`)
      }
      return {
        ...i,
        precoUnitario: precoNaForma(
          peca.produto,
          dados.formaPagamento === "DINHEIRO"
        ),
      }
    })
    const totalPecas = itens.reduce((acc, i) => acc + i.quantidade, 0)
    if (evento.pedidoMaxPecas !== null && totalPecas > evento.pedidoMaxPecas) {
      throw new ErroDeNegocio(
        `Esta campanha aceita até ${evento.pedidoMaxPecas} peças por pedido, e o seu tem ${totalPecas}.`
      )
    }

    const campos = {
      congregacaoId: dados.congregacaoId,
      liderNome: dados.liderNome,
      liderTelefone: dados.liderTelefone,
      formaPagamento: dados.formaPagamento,
      observacoes: dados.observacoes,
    }
    const agora = new Date()

    if (!atual) {
      const nova = await tx.solicitacao.create({
        data: {
          ...campos,
          codigo: await gerarProtocolo(tx),
          eventoId: evento.id,
          googleSub: lider.sub,
          solicitanteNome: lider.nome,
          solicitanteEmail: lider.email,
          tokenAcompanhamento: randomBytes(32).toString("base64url"),
          itens: { createMany: { data: itens } },
        } satisfies Prisma.SolicitacaoUncheckedCreateInput,
        include: { evento: { select: { nome: true } } },
      })
      await registrarHistorico(tx, nova.id, {
        autor: "LIDER",
        descricao: `Pedido enviado com ${totalPecas} peça(s)`,
        statusPara: "ABERTA",
      })
      return {
        codigo: nova.codigo,
        emailId: await enfileirarEmail(tx, nova, "RECEBIDO", agora),
        mensagem: "Pedido enviado!",
      }
    }

    const nomes = new Map(atual.itens.map((i) => [i.variacaoId, i.variacao]))
    const mudancas = descreverAlteracoes(
      { ...atual, congregacao: atual.congregacao.nome },
      { ...campos, congregacao: congregacao.nome, itens },
      (id) => descreverItem(pecas.get(id) ?? nomes.get(id) ?? null)
    )
    if (mudancas.length === 0) {
      return {
        codigo: atual.codigo,
        emailId: null,
        mensagem: "Nada mudou: o pedido já estava assim.",
      }
    }
    if (dados.versao !== atual.alteracoesLider) {
      throw new ErroDeNegocio(
        "Seu pedido foi alterado em outra aba ou aparelho. Recarregue a página e refaça a alteração."
      )
    }

    await tx.solicitacaoItem.deleteMany({ where: { solicitacaoId: atual.id } })
    await tx.solicitacao.update({
      where: { id: atual.id },
      data: {
        ...campos,
        // A conta é a mesma (sub); nome e e-mail podem ter mudado no Google.
        solicitanteNome: lider.nome,
        solicitanteEmail: lider.email,
        alteracoesLider: { increment: 1 },
        itens: { createMany: { data: itens } },
      },
    })
    await registrarHistorico(tx, atual.id, {
      autor: "LIDER",
      descricao: mudancas.join("; "),
    })
    return {
      codigo: atual.codigo,
      emailId: await enfileirarEmail(
        tx,
        { ...atual, solicitanteEmail: lider.email, evento },
        "ATUALIZADO",
        agora
      ),
      mensagem: "Pedido alterado!",
    }
  })
}
