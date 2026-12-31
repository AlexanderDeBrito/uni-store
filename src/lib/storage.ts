import { createHmac, timingSafeEqual } from "node:crypto"
import path from "node:path"
import { createClient } from "@supabase/supabase-js"

const BUCKET = "uni-store"

export const TIPOS_ACEITOS = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "application/pdf",
]

export const TAMANHO_MAXIMO = 10 * 1024 * 1024 // 10 MB

/**
 * A chave vai em cabeçalho HTTP, que só aceita ASCII. Se alguém colar o texto
 * de exemplo (com "→", "<", ">"), o erro apareceria como um críptico
 * "Cannot convert argument to a ByteString" — melhor detectar aqui.
 */
function chaveValida(chave: string | undefined): boolean {
  if (!chave || chave.length < 40) return false
  if (/[^\x20-\x7E]/.test(chave)) return false // caractere não-ASCII
  if (/[<>]/.test(chave)) return false // sobrou placeholder
  return true
}

/**
 * Armazenamento local (VPS): com STORAGE_DIR definido, os arquivos ficam no
 * disco do servidor e são servidos por /api/arquivos/... — sem Supabase.
 */
export const PREFIXO_LOCAL = "/api/arquivos/"

export function storageLocal(): string | null {
  const dir = process.env.STORAGE_DIR?.trim()
  return dir ? path.resolve(dir) : null
}

function supabaseConfigurado(): boolean {
  return Boolean(
    process.env.SUPABASE_URL && chaveValida(process.env.SUPABASE_SERVICE_ROLE_KEY)
  )
}

/** O upload funciona com disco local (STORAGE_DIR) ou com a service role key do Supabase. */
export function storageConfigurado(): boolean {
  return Boolean(storageLocal()) || supabaseConfigurado()
}

/** Caminho relativo seguro: pastas e nomes só com [a-zA-Z0-9._-], sem "..". */
export function caminhoValido(caminho: string): boolean {
  const partes = caminho.split("/")
  return (
    partes.length >= 2 &&
    partes.every((p) => /^[a-zA-Z0-9._-]+$/.test(p) && p !== "." && p !== "..")
  )
}

function assinatura(caminho: string, tipo: string, expira: number): string {
  const segredo = process.env.AUTH_SECRET
  if (!segredo) throw new Error("AUTH_SECRET não configurado.")
  return createHmac("sha256", segredo)
    .update(`${caminho}|${tipo}|${expira}`)
    .digest("hex")
}

/** Confere o token que autoriza um PUT em /api/arquivos/... */
export function tokenValido(
  caminho: string,
  tipo: string,
  expira: number,
  token: string
): boolean {
  if (!Number.isFinite(expira) || expira < Date.now()) return false
  const esperado = Buffer.from(assinatura(caminho, tipo, expira))
  const recebido = Buffer.from(token)
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido)
}

function client() {
  return createClient(
    process.env.SUPABASE_URL as string,
    process.env.SUPABASE_SERVICE_ROLE_KEY as string,
    { auth: { persistSession: false } }
  )
}

function nomeSeguro(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .slice(-80)
}

export type UploadAssinado = {
  signedUrl: string
  publicUrl: string
}

/**
 * Cria uma URL assinada para o navegador enviar o arquivo direto ao Supabase.
 *
 * Enviar via Server Action esbarraria no limite de corpo do Next (1 MB) e no
 * da Vercel (~4,5 MB); indo direto, só vale o limite do bucket (10 MB).
 */
export async function criarUploadAssinado(
  nomeArquivo: string,
  tipo: string,
  pasta: string
): Promise<UploadAssinado> {
  if (!TIPOS_ACEITOS.includes(tipo)) {
    throw new Error("Formato inválido. Use PNG, JPEG, WEBP ou PDF.")
  }
  if (!/^[a-z0-9-]+$/.test(pasta)) {
    throw new Error("Pasta de upload inválida.")
  }

  if (storageLocal()) {
    const caminho = `${pasta}/${Date.now()}-${nomeSeguro(nomeArquivo)}`
    const expira = Date.now() + 10 * 60 * 1000 // 10 minutos
    const params = new URLSearchParams({
      tipo,
      expira: String(expira),
      token: assinatura(caminho, tipo, expira),
    })
    return {
      signedUrl: `${PREFIXO_LOCAL}${caminho}?${params}`,
      publicUrl: `${PREFIXO_LOCAL}${caminho}`,
    }
  }

  if (!process.env.SUPABASE_URL) {
    throw new Error("Upload indisponível: falta configurar SUPABASE_URL.")
  }
  if (!chaveValida(process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error(
      "A SUPABASE_SERVICE_ROLE_KEY está inválida — parece o texto de exemplo. " +
        "Copie a chave real em Supabase → Settings → API → service_role."
    )
  }

  const caminho = `${pasta}/${Date.now()}-${nomeSeguro(nomeArquivo)}`
  const supabase = client()

  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUploadUrl(caminho)
  if (error || !data) {
    throw new Error(`Falha ao preparar o upload: ${error?.message ?? "erro"}`)
  }

  const base = process.env.SUPABASE_URL as string
  const signedUrl = data.signedUrl.startsWith("http")
    ? data.signedUrl
    : `${base}${data.signedUrl}`

  return {
    signedUrl,
    publicUrl: `${base}/storage/v1/object/public/${BUCKET}/${caminho}`,
  }
}

/** Garante que a URL gravada no banco veio mesmo do nosso bucket. */
export function urlDoBucket(url: string): boolean {
  if (storageLocal() && url.startsWith(PREFIXO_LOCAL)) {
    return caminhoValido(url.slice(PREFIXO_LOCAL.length))
  }
  const base = process.env.SUPABASE_URL
  if (!base) return false
  return url.startsWith(`${base}/storage/v1/object/public/${BUCKET}/`)
}
