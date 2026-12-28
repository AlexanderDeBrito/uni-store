/** Travas do seed, separadas dele para poderem ser testadas sem rodá-lo. */

type Ambiente = Record<string, string | undefined>

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"])
const CONFIRMACAO = "--confirmo-apagar-tudo"

export function lerAdminDoAmbiente(env: Ambiente): {
  email: string
  senha: string
} {
  const email = env.ADMIN_EMAIL?.trim()
  const senha = env.ADMIN_PASSWORD?.trim() ? env.ADMIN_PASSWORD : undefined
  if (!email || !senha) {
    throw new Error(
      "Seed abortado: defina ADMIN_EMAIL e ADMIN_PASSWORD no ambiente. Nada foi alterado."
    )
  }
  return { email, senha }
}

/** Lança se `--reset` puder atingir um banco que não é de desenvolvimento. */
export function conferirReset(args: string[], env: Ambiente): void {
  if (args.includes(CONFIRMACAO)) return

  let host = "desconhecido"
  try {
    host = new URL(env.DATABASE_URL ?? "").hostname
  } catch {
    // URL ausente ou inválida: tratada como não local.
  }
  const motivo =
    env.NODE_ENV === "production"
      ? "NODE_ENV=production"
      : !HOSTS_LOCAIS.has(host)
        ? `o banco "${host}" não é local`
        : null
  if (motivo) {
    throw new Error(
      `Reset recusado: ${motivo}. Ele APAGA TODOS os dados. ` +
        `Se é isso mesmo, acrescente ${CONFIRMACAO}. Nada foi alterado.`
    )
  }
}
