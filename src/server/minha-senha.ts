"use server"

import { compare } from "bcryptjs"
import {
  exigirNaAction,
  exigirTrocaPendente,
  signOut,
  type UsuarioAtual,
} from "@/lib/auth"
import { db } from "@/lib/db"
import {
  LIMITE_LOGIN,
  chaveLimite,
  consumirTentativa,
  zerarTentativas,
} from "@/lib/limite-tentativas"
import { gerarHash, novaSenhaSchema } from "@/lib/senha"
import type { ActionState } from "./action-state"

const IGUAL_A_ATUAL = "A nova senha precisa ser diferente da atual."

const lerNovaSenha = (formData: FormData) =>
  novaSenhaSchema.safeParse({
    nova: formData.get("nova"),
    confirmacao: formData.get("confirmacao"),
  })

async function buscarHash(id: string): Promise<string> {
  const { senhaHash } = await db.usuario.findUniqueOrThrow({
    where: { id },
    select: { senhaHash: true },
  })
  return senhaHash
}

/** Grava a senha nova, derruba todas as sessões e volta ao login. */
async function concluirTroca(
  { id, versaoSessao }: UsuarioAtual,
  nova: string
): Promise<ActionState> {
  const senhaHash = await gerarHash(nova)
  const trocou = await db.$transaction(async (tx) => {
    // A versão no filtro impede desfazer uma revogação ou redefinição feita
    // por um administrador enquanto esta troca acontecia.
    const { count } = await tx.usuario.updateMany({
      where: { id, versaoSessao, ativo: true },
      data: {
        senhaHash,
        deveTrocarSenha: false,
        versaoSessao: { increment: 1 },
      },
    })
    if (count === 0) return false
    await tx.auditoriaAcesso.create({
      data: { acao: "SENHA_ALTERADA", autorId: id, alvoId: id },
    })
    return true
  })
  if (!trocou) {
    return { ok: false, message: "Seu acesso mudou. Saia e entre de novo." }
  }
  return signOut({ redirectTo: "/login?aviso=senha-alterada" })
}

/** "Minha senha": exige a senha atual. */
export async function alterarMinhaSenha(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const acesso = await exigirNaAction("dashboard.ver") // todo papel tem
  if (!acesso.ok) return acesso
  const { usuario } = acesso

  const atual = formData.get("atual")
  if (typeof atual !== "string" || !atual) {
    return { ok: false, message: "Informe a senha atual." }
  }
  const parsed = lerNovaSenha(formData)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }

  const chave = chaveLimite("senha-atual", usuario.id)
  if (!(await consumirTentativa(chave, LIMITE_LOGIN))) {
    return {
      ok: false,
      message: "Muitas tentativas. Espere 15 minutos e tente de novo.",
    }
  }
  if (!(await compare(atual, await buscarHash(usuario.id)))) {
    return { ok: false, message: "A senha atual não confere." }
  }
  await zerarTentativas(chave)

  const { nova } = parsed.data
  if (nova === atual) return { ok: false, message: IGUAL_A_ATUAL }
  return concluirTroca(usuario, nova)
}

/**
 * Troca da senha provisória. Não pede a atual, que a pessoa acabou de usar para
 * entrar; por isso só funciona enquanto a troca estiver pendente.
 */
export async function trocarSenhaProvisoria(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const usuario = await exigirTrocaPendente()

  const parsed = lerNovaSenha(formData)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0].message }
  }
  const { nova } = parsed.data
  if (await compare(nova, await buscarHash(usuario.id))) {
    return { ok: false, message: IGUAL_A_ATUAL }
  }
  return concluirTroca(usuario, nova)
}
