import { afterAll, beforeEach, inject, vi } from "vitest"
import { exigirBancoDeTeste } from "./helpers/ambiente"

// Antes de qualquer import de "@/lib/db": o PrismaClient lê estas variáveis.
// Sobrescreve o que vier do ambiente, para nunca herdar um banco de verdade.
const url = exigirBancoDeTeste(inject("databaseUrl"))
process.env.DATABASE_URL = url
process.env.DIRECT_URL = url

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))
vi.mock("next/navigation", () => import("./helpers/navegacao"))
vi.mock("next/headers", () => import("./helpers/cabecalhos"))
vi.mock("next-auth", () => import("./helpers/sessao"))
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (await import("./helpers/depois")).after,
}))

// Import tardio: estes módulos carregam o PrismaClient.
beforeEach(async () => {
  const { limparBanco } = await import("./helpers/banco")
  const { semSessao } = await import("./helpers/sessao")
  const { definirIp, limparCookies } = await import("./helpers/cabecalhos")
  const { esquecerTarefas } = await import("./helpers/depois")
  vi.clearAllMocks()
  semSessao()
  limparCookies()
  esquecerTarefas()
  definirIp("203.0.113.1")
  await limparBanco()
})

afterAll(async () => {
  const { db } = await import("@/lib/db")
  await db.$disconnect()
})
