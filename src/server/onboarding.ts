"use server"

import { revalidatePath } from "next/cache"
import { exigirNaAction } from "@/lib/auth"
import { db } from "@/lib/db"
import { z } from "@/lib/zod"
import type { ActionState } from "./action-state"

const fimSchema = z.enum(["concluido", "pulado"])

/** Registra como a pessoa saiu do onboarding: nos dois casos ele não abre mais sozinho. */
export async function encerrarOnboarding(
  fim: z.infer<typeof fimSchema>
): Promise<ActionState> {
  const acesso = await exigirNaAction("dashboard.ver") // todo papel tem
  if (!acesso.ok) return acesso
  const lido = fimSchema.safeParse(fim)
  if (!lido.success) return { ok: false, message: "Opção inválida." }

  const agora = new Date()
  await db.usuario.update({
    where: { id: acesso.usuario.id },
    data:
      lido.data === "concluido"
        ? { onboardingConcluidoEm: agora }
        : { onboardingPuladoEm: agora },
  })
  revalidatePath("/configuracoes")
  return { ok: true }
}