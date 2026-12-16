/**
 * Migração das artes: baixa do bucket público do Supabase para o disco local
 * (STORAGE_DIR) e reescreve as URLs no banco para /api/arquivos/...
 *
 *   npx tsx prisma/migrar-arquivos.ts https://<project-ref>.supabase.co
 *
 * Pode ser rodado mais de uma vez: o que já foi migrado é ignorado.
 */
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { PrismaClient } from "@prisma/client"

const db = new PrismaClient()
const BUCKET = "uni-store"
const PREFIXO_LOCAL = "/api/arquivos/"

/** Mesmo critério do upload (nomeSeguro em src/lib/storage.ts): a rota /api/arquivos só serve esses nomes. */
function parteSegura(parte: string): string {
  return parte
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .slice(-80)
}

async function main() {
  const base = process.argv[2]?.replace(/\/+$/, "")
  const raiz = process.env.STORAGE_DIR
  if (!base || !raiz) {
    console.error("Uso: STORAGE_DIR=... npx tsx prisma/migrar-arquivos.ts <SUPABASE_URL>")
    process.exit(1)
  }
  const prefixoSupabase = `${base}/storage/v1/object/public/${BUCKET}/`

  // [tabela, coluna] de cada campo que guarda URL de arquivo.
  const campos: Array<[string, string]> = [
    ["Modelo", "arquivoUrl"],
    ["Produto", "imagemUrl"],
    ["PedidoProducao", "arteUrl"],
  ]

  let ok = 0
  let falhas = 0
  for (const [tabela, coluna] of campos) {
    const linhas = await db.$queryRawUnsafe<Array<{ id: string; url: string }>>(
      `SELECT id, "${coluna}" AS url FROM "${tabela}" WHERE "${coluna}" LIKE $1`,
      `${prefixoSupabase}%`
    )
    for (const { id, url } of linhas) {
      const original = decodeURIComponent(url.slice(prefixoSupabase.length))
      const caminho = original.split("/").map(parteSegura).join("/")
      if (caminho.split("/").some((p) => p === "." || p === ".." || p === "")) {
        console.warn(`  ignorado (caminho estranho): ${url}`)
        falhas++
        continue
      }
      try {
        const resp = await fetch(url)
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const destino = path.join(raiz, caminho)
        await mkdir(path.dirname(destino), { recursive: true })
        await writeFile(destino, Buffer.from(await resp.arrayBuffer()))
        await db.$executeRawUnsafe(
          `UPDATE "${tabela}" SET "${coluna}" = $1 WHERE id = $2`,
          `${PREFIXO_LOCAL}${caminho}`,
          id
        )
        ok++
      } catch (e) {
        console.warn(`  falhou ${tabela}.${coluna} ${id}: ${(e as Error).message}`)
        falhas++
      }
    }
  }
  console.log(`Arquivos migrados: ${ok}. Falhas: ${falhas}.`)
  if (falhas) process.exitCode = 1
}

main().finally(() => db.$disconnect())
