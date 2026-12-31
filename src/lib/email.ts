import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { after } from "next/server"
import { createTransport } from "nodemailer"
import type { Prisma, TipoEmail } from "@prisma/client"
import { db } from "@/lib/db"
import { assuntoDoEmail, montarEmail } from "@/lib/email-pedido"
import { INCLUIR_NO_RESUMO } from "@/lib/pedido-resumo"
import { umaLinha } from "@/lib/texto"

/**
 * Fila de e-mails do pedido. O registro nasce na transação do que aconteceu; o
 * envio é depois dela, e falhar aqui nunca desfaz o pedido: fica FALHOU, e o
 * administrador reenvia pela tela.
 */

type Tx = Prisma.TransactionClient

export type Mensagem = {
  id: string
  para: string
  assunto: string
  texto: string
  html: string
}

/** Erro com texto que pode ser gravado e mostrado: sem segredo nem endereço. */
export class ErroDeEnvio extends Error {}

const SEGUNDO = 1000
/** Outro processo ainda pode estar enviando: espera antes de repetir. */
const TENTATIVA_EM_CURSO = 60 * SEGUNDO

async function gravarEmArquivo(m: Mensagem) {
  if (process.env.NODE_ENV === "production") {
    throw new ErroDeEnvio("EMAIL_MODO=arquivo não vale em produção")
  }
  const pasta = path.join(
    /* turbopackIgnore: true */ process.cwd(),
    ".dev-local",
    "emails"
  )
  await mkdir(pasta, { recursive: true })
  const nome = `${new Date().toISOString().replace(/[:.]/g, "-")}-${m.id}`
  await writeFile(
    path.join(pasta, `${nome}.txt`),
    `Para: ${m.para}\nAssunto: ${m.assunto}\n\n${m.texto}`
  )
  await writeFile(path.join(pasta, `${nome}.html`), m.html)
}

async function enviarPorSmtp(m: Mensagem) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) {
    throw new ErroDeEnvio("Envio de e-mail não configurado no servidor")
  }
  const port = Number(SMTP_PORT || 587)
  const transporte = createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    // Nas outras portas a senha só sai depois do STARTTLS.
    requireTLS: port !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 10 * SEGUNDO,
    greetingTimeout: 10 * SEGUNDO,
    socketTimeout: 20 * SEGUNDO,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  try {
    await transporte.sendMail({
      from: SMTP_FROM,
      // Como objeto, o endereço não passa pela leitura de lista de destinatários.
      to: { name: "", address: m.para },
      subject: m.assunto,
      text: m.texto,
      html: m.html,
    })
  } catch (e) {
    throw new ErroDeEnvio(explicarFalha(e))
  } finally {
    transporte.close()
  }
}

const FALHAS_SMTP: Record<string, string> = {
  EAUTH: "O servidor de e-mail recusou o usuário ou a senha",
  ECONNECTION: "Sem conexão com o servidor de e-mail",
  ESOCKET: "Sem conexão com o servidor de e-mail",
  EDNS: "Servidor de e-mail não encontrado",
  ETIMEDOUT: "O servidor de e-mail demorou a responder",
  ETLS: "O servidor de e-mail não aceitou conexão segura",
  EENVELOPE: "O servidor de e-mail recusou o remetente ou o destinatário",
  EMESSAGE: "O servidor de e-mail recusou a mensagem",
}

/** A mensagem original pode citar usuário e endereço; só os códigos saem. */
function explicarFalha(e: unknown): string {
  const { code, responseCode } = e as { code?: unknown; responseCode?: unknown }
  const texto =
    (typeof code === "string" && FALHAS_SMTP[code]) || "Falha ao enviar o e-mail"
  return typeof responseCode === "number" ? `${texto} (${responseCode})` : texto
}

async function transmitir(m: Mensagem) {
  if (process.env.EMAIL_MODO === "arquivo") return gravarEmArquivo(m)
  return enviarPorSmtp(m)
}

/**
 * Põe o e-mail na fila, dentro da transação de quem chama. Devolve null para
 * pedido antigo, de quando o líder não se identificava: não há para quem enviar.
 */
export async function enfileirarEmail(
  tx: Tx,
  pedido: {
    id: string
    codigo: string
    solicitanteEmail: string | null
    evento: { nome: string }
  },
  tipo: TipoEmail,
  ocorridoEm: Date
): Promise<string | null> {
  if (!pedido.solicitanteEmail) return null
  const { id } = await tx.emailEnvio.create({
    data: {
      solicitacaoId: pedido.id,
      tipo,
      destinatario: pedido.solicitanteEmail,
      assunto: assuntoDoEmail(tipo, pedido),
      ocorridoEm,
    },
    select: { id: true },
  })
  return id
}

export type ResultadoDoEnvio = "ENVIADO" | "FALHOU" | "EM_CURSO" | "NAO_ACHADO"

/** Tenta enviar um e-mail da fila e grava o resultado. Não lança. */
export async function enviarEmail(emailId: string): Promise<ResultadoDoEnvio> {
  const email = await db.emailEnvio.findUnique({
    where: { id: emailId },
    include: { solicitacao: { include: INCLUIR_NO_RESUMO } },
  })
  if (!email) return "NAO_ACHADO"

  // Só segue quem conseguir marcar a tentativa: dois cliques, um e-mail.
  const agora = new Date()
  const { count } = await db.emailEnvio.updateMany({
    where: {
      id: emailId,
      tentativas: email.tentativas,
      OR: [
        { status: { not: "PENDENTE" } },
        { ultimaTentativaEm: null },
        {
          ultimaTentativaEm: {
            lt: new Date(agora.getTime() - TENTATIVA_EM_CURSO),
          },
        },
      ],
    },
    data: {
      status: "PENDENTE",
      tentativas: { increment: 1 },
      ultimaTentativaEm: agora,
    },
  })
  if (count === 0) return "EM_CURSO"

  try {
    const corpo = montarEmail(email.tipo, email.solicitacao, email.ocorridoEm)
    await transmitir({
      id: email.id,
      para: email.destinatario,
      assunto: umaLinha(email.assunto),
      ...corpo,
    })
  } catch (e) {
    const ultimoErro =
      e instanceof ErroDeEnvio ? e.message : "Falha ao preparar o e-mail"
    console.error("[enviarEmail]", emailId, ultimoErro)
    await db.emailEnvio.update({
      where: { id: emailId },
      data: { status: "FALHOU", ultimoErro },
    })
    return "FALHOU"
  }
  await db.emailEnvio.update({
    where: { id: emailId },
    data: { status: "ENVIADO", enviadoEm: new Date(), ultimoErro: null },
  })
  return "ENVIADO"
}

/** Envia depois da resposta: quem fez o pedido não espera o servidor de e-mail. */
export function enviarDepois(ids: (string | null)[]): void {
  const fila = ids.filter((id) => id !== null)
  if (fila.length === 0) return
  after(async () => {
    for (const id of fila) {
      try {
        await enviarEmail(id)
      } catch {
        // Banco fora: o registro continua PENDENTE e dá para reenviar na tela.
        console.error("[enviarDepois]", id)
      }
    }
  })
}
