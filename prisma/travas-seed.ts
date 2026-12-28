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

/** Endereço do banco na URL; "desconhecido" quando ausente ou inválida. */
function hostDoBanco(url: string | undefined): string {
  try {
    return new URL(url ?? "").hostname
  } catch {
    return "desconhecido"
  }
}

/**
 * Trava do `npm run dev:local`: lança se o terminal estiver apontando para um
 * banco de fora. O script nem usaria esse banco, mas é sinal de janela errada.
 */
export function conferirAmbienteLocal(env: Ambiente): void {
  for (const nome of ["DATABASE_URL", "DIRECT_URL"]) {
    if (!env[nome]) continue
    const host = hostDoBanco(env[nome])
    if (!HOSTS_LOCAIS.has(host)) {
      throw new Error(
        `dev:local recusado: ${nome} aponta para "${host}", que não é local. Nada foi iniciado.`
      )
    }
  }
}

/** Lança se `--reset` puder atingir um banco que não é de desenvolvimento. */
export function conferirReset(args: string[], env: Ambiente): void {
  if (args.includes(CONFIRMACAO)) return

  const host = hostDoBanco(env.DATABASE_URL)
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
