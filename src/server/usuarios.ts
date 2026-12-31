"use server"

import { revalidatePath } from "next/cache"
import { z } from "@/lib/zod"
import { Prisma, type PapelUsuario } from "@prisma/client"
import { SEM_PERMISSAO, exigirNaAction } from "@/lib/auth"
import { PAPEIS } from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import { db } from "@/lib/db"
import { ErroDeNegocio } from "@/lib/erros"
import { chaveLimite, zerarTentativas } from "@/lib/limite-tentativas"
import { gerarHash, gerarSenhaProvisoria } from "@/lib/senha"
import { buscarUsuarioPorLogin } from "@/lib/usuarios"
import type { ActionState } from "./action-state"

const DADOS_INVALIDOS = "Dados inválidos."
const LOGIN_EM_USO = "Já existe um usuário com esse e-mail ou usuário."

const idSchema = z.string().min(1).max(100)

// Fechados: campo desconhecido (versaoSessao, senhaHash...) recusa o envio.
const dadosSchema = z.strictObject({
  nome: z
    .string(DADOS_INVALIDOS)
    .trim()
    .min(1, "Informe o nome completo.")
    .max(120, "O nome é longo demais."),
  email: z
    .string(DADOS_INVALIDOS)
    .trim()
    .toLowerCase()
    .min(1, "Informe o e-mail ou usuário.")
    .max(120, "O e-mail ou usuário é longo demais.")
    .regex(/^\S+$/, "O e-mail ou usuário não pode ter espaços."),
  papel: z.enum(["ADMIN", "OPERADOR"], "Escolha o papel."),
  ativo: z.boolean(DADOS_INVALIDOS),
})
const edicaoSchema = dadosSchema.extend({ id: idSchema })

export type DadosUsuario = z.infer<typeof dadosSchema>
export type EdicaoUsuario = z.infer<typeof edicaoSchema>

/** `senhaProvisoria` só existe nesta resposta: no banco fica apenas o hash. */
export type ResultadoComSenha = ActionState & { senhaProvisoria?: string }

export type RegistroHistorico = {
  id: string
  oQue: string
  quem: string
  quando: string
}

function mensagemDe(erro: z.ZodError): string {
  const [{ code, message }] = erro.issues
  return code === "unrecognized_keys" ? DADOS_INVALIDOS : message
}

/** Erros previstos viram mensagem; o resto continua subindo. */
function mensagemDoErro(e: unknown): { ok: false; message: string } {
  if (e instanceof ErroDeNegocio) return { ok: false, message: e.message }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return { ok: false, message: LOGIN_EM_USO }
  }
  throw e
}

type Alvo = {
  id: string
  nome: string
  email: string
  papel: PapelUsuario
  ativo: boolean
}
type Situacao = Pick<Alvo, "papel" | "ativo">

const ehAdminAtivo = ({ papel, ativo }: Situacao) => papel === "ADMIN" && ativo

/**
 * Altera um usuário com ele e todos os administradores ativos travados, sempre
 * na mesma ordem. Duas requisições simultâneas passam uma de cada vez, e a
 * segunda já enxerga o que a primeira gravou — inclusive se o próprio autor
 * acabou de perder o acesso.
 */
async function alterarComTrava(
  autorId: string,
  alvoId: string,
  alterar: (
    tx: Prisma.TransactionClient,
    alvo: Alvo,
    /** Lança se a mudança tirar um administrador que não pode sair. */
    conferirSaida: (depois: Situacao) => void
  ) => Promise<void>
): Promise<void> {
  await db.$transaction(async (tx) => {
    // NO KEY UPDATE: não segura as vendas, que só referenciam o usuário.
    const travados = await tx.$queryRaw<Alvo[]>`
      SELECT "id", "nome", "email", "papel"::text AS "papel", "ativo"
      FROM "Usuario"
      WHERE ("papel" = 'ADMIN' AND "ativo") OR "id" = ${alvoId}
      ORDER BY "id"
      FOR NO KEY UPDATE
    `
    const admins = travados.filter(ehAdminAtivo)
    if (!admins.some((u) => u.id === autorId)) {
      throw new ErroDeNegocio(SEM_PERMISSAO)
    }
    const alvo = travados.find((u) => u.id === alvoId)
    if (!alvo) throw new ErroDeNegocio("Usuário não encontrado.")

    await alterar(tx, alvo, (depois) => {
      if (!ehAdminAtivo(alvo) || ehAdminAtivo(depois)) return
      if (admins.length === 1) {
        throw new ErroDeNegocio(
          "Este é o último administrador ativo: ele não pode ser revogado nem rebaixado."
        )
      }
      if (alvo.id === autorId) {
        throw new ErroDeNegocio(
          "Você não pode revogar nem rebaixar o seu próprio acesso."
        )
      }
    })
  })
}

export async function criarUsuario(
  dados: DadosUsuario
): Promise<ResultadoComSenha> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = dadosSchema.safeParse(dados)
  if (!parsed.success) return { ok: false, message: mensagemDe(parsed.error) }
  const { nome, email, papel, ativo } = parsed.data

  const senhaProvisoria = gerarSenhaProvisoria()
  const senhaHash = await gerarHash(senhaProvisoria)
  try {
    // O índice único diferencia maiúsculas; esta conferência, não.
    if (await buscarUsuarioPorLogin(db, email)) {
      throw new ErroDeNegocio(LOGIN_EM_USO)
    }
    // Usuário e auditoria aninhada vão na mesma transação.
    await db.usuario.create({
      data: {
        nome,
        email,
        papel,
        ativo,
        senhaHash,
        deveTrocarSenha: true,
        auditoriasSofridas: {
          create: {
            acao: "USUARIO_CRIADO",
            autorId: acesso.usuario.id,
            detalhe: { papel, ativo },
          },
        },
      },
    })
  } catch (e) {
    return mensagemDoErro(e)
  }

  revalidatePath("/configuracoes/usuarios")
  return { ok: true, message: "Usuário criado.", senhaProvisoria }
}

export async function editarUsuario(dados: EdicaoUsuario): Promise<ActionState> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso

  const parsed = edicaoSchema.safeParse(dados)
  if (!parsed.success) return { ok: false, message: mensagemDe(parsed.error) }
  const { id, nome, email, papel, ativo } = parsed.data
  const autorId = acesso.usuario.id

  try {
    await alterarComTrava(autorId, id, async (tx, alvo, conferirSaida) => {
      conferirSaida({ papel, ativo })
      const donoDoLogin = await buscarUsuarioPorLogin(tx, email)
      if (donoDoLogin && donoDoLogin.id !== id) {
        throw new ErroDeNegocio(LOGIN_EM_USO)
      }

      // Só o nome dos campos: o valor antigo do login não precisa ficar aqui.
      const campos = [
        ...(nome !== alvo.nome ? ["nome"] : []),
        ...(email !== alvo.email ? ["login"] : []),
      ]
      const auditorias: Prisma.AuditoriaAcessoCreateManyInput[] = []
      const auditar = (
        acao: Prisma.AuditoriaAcessoCreateManyInput["acao"],
        detalhe?: Prisma.InputJsonObject
      ) => auditorias.push({ acao, autorId, alvoId: id, detalhe })
      if (campos.length > 0) auditar("USUARIO_EDITADO", { campos })
      if (papel !== alvo.papel) {
        auditar("PAPEL_ALTERADO", { de: alvo.papel, para: papel })
      }
      if (ativo !== alvo.ativo) {
        auditar(ativo ? "ACESSO_REATIVADO" : "ACESSO_REVOGADO")
      }
      if (auditorias.length === 0) return

      const revogou = alvo.ativo && !ativo
      await tx.usuario.update({
        where: { id },
        data: {
          nome,
          email,
          papel,
          ativo,
          ...(revogou && { versaoSessao: { increment: 1 } }),
        },
      })
      await tx.auditoriaAcesso.createMany({ data: auditorias })
    })
  } catch (e) {
    return mensagemDoErro(e)
  }

  revalidatePath("/configuracoes/usuarios")
  return { ok: true, message: "Usuário atualizado." }
}

export async function revogarAcesso(id: string): Promise<ActionState> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso
  if (!idSchema.safeParse(id).success) {
    return { ok: false, message: DADOS_INVALIDOS }
  }

  const autorId = acesso.usuario.id
  try {
    await alterarComTrava(autorId, id, async (tx, alvo, conferirSaida) => {
      if (!alvo.ativo) {
        throw new ErroDeNegocio("O acesso deste usuário já está revogado.")
      }
      conferirSaida({ papel: alvo.papel, ativo: false })
      await tx.usuario.update({
        where: { id },
        data: { ativo: false, versaoSessao: { increment: 1 } },
      })
      await tx.auditoriaAcesso.create({
        data: { acao: "ACESSO_REVOGADO", autorId, alvoId: id },
      })
    })
  } catch (e) {
    return mensagemDoErro(e)
  }

  revalidatePath("/configuracoes/usuarios")
  return { ok: true, message: "Acesso revogado." }
}

export async function reativarAcesso(id: string): Promise<ActionState> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso
  if (!idSchema.safeParse(id).success) {
    return { ok: false, message: DADOS_INVALIDOS }
  }

  const autorId = acesso.usuario.id
  try {
    await alterarComTrava(autorId, id, async (tx, alvo) => {
      if (alvo.ativo) throw new ErroDeNegocio("Este usuário já está ativo.")
      await tx.usuario.update({ where: { id }, data: { ativo: true } })
      await tx.auditoriaAcesso.create({
        data: { acao: "ACESSO_REATIVADO", autorId, alvoId: id },
      })
    })
  } catch (e) {
    return mensagemDoErro(e)
  }

  revalidatePath("/configuracoes/usuarios")
  return { ok: true, message: "Acesso reativado." }
}

export async function redefinirSenha(id: string): Promise<ResultadoComSenha> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso
  if (!idSchema.safeParse(id).success) {
    return { ok: false, message: DADOS_INVALIDOS }
  }
  const autorId = acesso.usuario.id
  // Senão uma sessão esquecida aberta trocaria a senha sem saber a atual.
  if (id === autorId) {
    return {
      ok: false,
      message: 'Para trocar a sua própria senha, use "Minha senha".',
    }
  }

  const senhaProvisoria = gerarSenhaProvisoria()
  const senhaHash = await gerarHash(senhaProvisoria)
  let login = ""
  try {
    await alterarComTrava(autorId, id, async (tx, alvo) => {
      login = alvo.email
      await tx.usuario.update({
        where: { id },
        data: {
          senhaHash,
          deveTrocarSenha: true,
          versaoSessao: { increment: 1 },
        },
      })
      await tx.auditoriaAcesso.create({
        data: { acao: "SENHA_REDEFINIDA", autorId, alvoId: id },
      })
    })
  } catch (e) {
    return mensagemDoErro(e)
  }
  // Quem esqueceu a senha costuma chegar aqui já bloqueado por errar demais.
  await zerarTentativas(chaveLimite("login", login.toLowerCase()))

  revalidatePath("/configuracoes/usuarios")
  return { ok: true, message: "Senha redefinida.", senhaProvisoria }
}

const ACOES = {
  USUARIO_CRIADO: "Usuário criado",
  USUARIO_EDITADO: "Cadastro editado",
  PAPEL_ALTERADO: "Papel alterado",
  ACESSO_REVOGADO: "Acesso revogado",
  ACESSO_REATIVADO: "Acesso reativado",
  SENHA_REDEFINIDA: "Senha redefinida",
  SENHA_ALTERADA: "Senha alterada pela própria pessoa",
} as const

const papelSchema = z.enum(["ADMIN", "OPERADOR"])
const detalheSchema = z.union([
  z.object({ de: papelSchema, para: papelSchema }),
  z.object({ papel: papelSchema, ativo: z.boolean() }),
  z.object({ campos: z.array(z.string()) }),
])

function descrever(acao: keyof typeof ACOES, detalhe: Prisma.JsonValue): string {
  const lido = detalheSchema.safeParse(detalhe)
  if (!lido.success) return ACOES[acao]
  const d = lido.data
  if ("de" in d) return `${ACOES[acao]}: de ${PAPEIS[d.de]} para ${PAPEIS[d.para]}`
  if ("campos" in d) return `${ACOES[acao]}: ${d.campos.join(" e ")}`
  return `${ACOES[acao]} como ${PAPEIS[d.papel]}${d.ativo ? "" : ", sem acesso"}`
}

/** Últimos 100 registros de acesso de um usuário, do mais novo ao mais antigo. */
export async function buscarHistorico(
  id: string
): Promise<
  { ok: true; registros: RegistroHistorico[] } | { ok: false; message: string }
> {
  const acesso = await exigirNaAction("usuarios.gerenciar")
  if (!acesso.ok) return acesso
  if (!idSchema.safeParse(id).success) {
    return { ok: false, message: DADOS_INVALIDOS }
  }

  const linhas = await db.auditoriaAcesso.findMany({
    where: { alvoId: id },
    select: {
      id: true,
      acao: true,
      detalhe: true,
      criadoEm: true,
      autor: { select: { nome: true } },
    },
    orderBy: [{ criadoEm: "desc" }, { id: "desc" }],
    take: 100,
  })
  return {
    ok: true,
    registros: linhas.map((l) => ({
      id: l.id,
      oQue: descrever(l.acao, l.detalhe),
      quem: l.autor?.nome ?? "Script no servidor",
      quando: formatarDataHora(l.criadoEm),
    })),
  }
}
