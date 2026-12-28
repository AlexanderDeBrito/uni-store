const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1"])

/**
 * Aborta se a URL não for de um banco de teste. Os testes esvaziam todas as
 * tabelas, então as duas condições são obrigatórias:
 * - host local, ou exatamente a TEST_DATABASE_URL informada;
 * - nome do banco com "test" (protege quem apontar TEST_DATABASE_URL errado).
 */
export function exigirBancoDeTeste(
  url: string | undefined,
  urlExplicita: string | undefined = process.env.TEST_DATABASE_URL
): string {
  if (!url) throw new Error("Testes abortados: DATABASE_URL não definida.")

  let destino: URL
  try {
    destino = new URL(url)
  } catch {
    // Sem repetir a URL: ela pode conter senha.
    throw new Error("Testes abortados: DATABASE_URL não é uma URL válida.")
  }

  if (!HOSTS_LOCAIS.has(destino.hostname) && url !== urlExplicita) {
    throw new Error(
      `Testes abortados: "${destino.hostname}" não é local nem a TEST_DATABASE_URL.`
    )
  }
  const banco = destino.pathname.slice(1)
  if (!/test/i.test(banco)) {
    throw new Error(
      `Testes abortados: o banco "${banco}" não tem "test" no nome.`
    )
  }
  return url
}
