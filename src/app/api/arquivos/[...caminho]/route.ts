import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import {
  TAMANHO_MAXIMO,
  TIPOS_ACEITOS,
  caminhoValido,
  storageLocal,
  tokenValido,
} from "@/lib/storage"

export const dynamic = "force-dynamic"

/**
 * Armazenamento de artes no disco da VPS (ativo quando STORAGE_DIR está definido).
 *   GET  /api/arquivos/<pasta>/<arquivo>  -> serve o arquivo (público, como o bucket)
 *   PUT  /api/arquivos/<pasta>/<arquivo>?tipo&expira&token -> grava (URL assinada)
 */

const TIPO_POR_EXTENSAO: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
}

type Ctx = { params: Promise<{ caminho: string[] }> }

async function resolver(ctx: Ctx) {
  const raiz = storageLocal()
  if (!raiz) return null
  const caminho = (await ctx.params).caminho.join("/")
  if (!caminhoValido(caminho)) return null
  const absoluto = path.resolve(raiz, caminho)
  if (!absoluto.startsWith(raiz + path.sep)) return null
  return { caminho, absoluto }
}

export async function GET(_req: Request, ctx: Ctx) {
  const alvo = await resolver(ctx)
  if (!alvo) return new Response("Não encontrado", { status: 404 })
  try {
    const dados = await readFile(alvo.absoluto)
    const tipo =
      TIPO_POR_EXTENSAO[path.extname(alvo.absoluto).toLowerCase()] ??
      "application/octet-stream"
    return new Response(new Uint8Array(dados), {
      headers: {
        "Content-Type": tipo,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch {
    return new Response("Não encontrado", { status: 404 })
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  const alvo = await resolver(ctx)
  if (!alvo) return new Response("Caminho inválido", { status: 400 })

  const url = new URL(req.url)
  const tipo = url.searchParams.get("tipo") ?? ""
  const expira = Number(url.searchParams.get("expira"))
  const token = url.searchParams.get("token") ?? ""
  if (!TIPOS_ACEITOS.includes(tipo) || !tokenValido(alvo.caminho, tipo, expira, token)) {
    return new Response("Upload não autorizado", { status: 403 })
  }

  const tamanhoDeclarado = Number(req.headers.get("content-length") ?? 0)
  if (tamanhoDeclarado > TAMANHO_MAXIMO) {
    return new Response("Arquivo maior que 10 MB", { status: 413 })
  }
  const dados = Buffer.from(await req.arrayBuffer())
  if (dados.length === 0 || dados.length > TAMANHO_MAXIMO) {
    return new Response("Arquivo vazio ou maior que 10 MB", { status: 413 })
  }

  await mkdir(path.dirname(alvo.absoluto), { recursive: true })
  try {
    await writeFile(alvo.absoluto, dados, { flag: "wx" }) // nunca sobrescreve
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
    return new Response("Este arquivo já foi enviado", { status: 409 })
  }
  return new Response(null, { status: 200 })
}
