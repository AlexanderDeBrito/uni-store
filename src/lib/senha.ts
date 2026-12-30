import { randomInt } from "node:crypto"
import { hash, truncates } from "bcryptjs"
import { z } from "@/lib/zod"
import { SENHA_MINIMA } from "@/lib/constantes"

/** Sem 0/O, 1/l/I: a senha provisória costuma ser ditada ou digitada à mão. */
const ALFABETO = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"

/** Quatro blocos de quatro caracteres sorteados (cerca de 92 bits). */
export function gerarSenhaProvisoria(): string {
  const bloco = () =>
    Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("")
  return Array.from({ length: 4 }, bloco).join("-")
}

export function gerarHash(senha: string): Promise<string> {
  return hash(senha, 10)
}

/** Senha escolhida pela própria pessoa, com a confirmação. */
export const novaSenhaSchema = z
  .strictObject({
    nova: z
      .string("Informe a nova senha.")
      .min(
        SENHA_MINIMA,
        `A nova senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`
      )
      // O bcrypt ignora o que passa de 72 bytes: aceitar seria enganar.
      .refine((s) => !truncates(s), "A nova senha é longa demais."),
    confirmacao: z.string("Repita a nova senha."),
  })
  .refine((d) => d.nova === d.confirmacao, "As senhas não conferem.")
