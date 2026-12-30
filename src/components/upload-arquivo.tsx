"use client"

import { useRef, useState } from "react"
import { Check, FileText, Loader2, Upload, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { prepararUpload } from "@/server/upload"

const TIPOS = ["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"]
const MAXIMO = 10 * 1024 * 1024

export type ArquivoEnviado = {
  url: string
  nome: string
  tipo: string
}

/**
 * Envia o arquivo direto ao Supabase Storage (via URL assinada) e expõe o
 * resultado em inputs escondidos, para o formulário só carregar a URL.
 */
export function UploadArquivo({
  pasta,
  rotulo,
  campoUrl,
  campoNome,
  campoTipo,
  disponivel,
  arquivoAtual,
}: {
  pasta: string
  rotulo: string
  campoUrl: string
  campoNome: string
  campoTipo: string
  disponivel: boolean
  arquivoAtual?: string | null
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [enviado, setEnviado] = useState<ArquivoEnviado | null>(null)
  const [escolhido, setEscolhido] = useState<string | null>(null)

  async function aoEscolher(arquivo: File) {
    setErro(null)
    setEscolhido(arquivo.name)
    // Libera escolher o mesmo arquivo de novo depois de um erro.
    if (inputRef.current) inputRef.current.value = ""

    if (!TIPOS.includes(arquivo.type)) {
      setErro("Formato inválido. Use PNG, JPEG, WEBP ou PDF.")
      return
    }
    if (arquivo.size > MAXIMO) {
      setErro(
        `Arquivo muito grande (${(arquivo.size / 1024 / 1024).toFixed(1)} MB). O limite é 10 MB.`
      )
      return
    }

    setEnviando(true)
    try {
      const preparo = await prepararUpload(arquivo.name, arquivo.type, pasta)
      if (!preparo.ok) {
        setErro(preparo.message)
        return
      }

      const resposta = await fetch(preparo.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": arquivo.type },
        body: arquivo,
      })
      if (!resposta.ok) {
        setErro(`Falha ao enviar o arquivo (${resposta.status}).`)
        return
      }

      setEnviado({
        url: preparo.publicUrl,
        nome: arquivo.name,
        tipo: arquivo.type,
      })
    } catch {
      setErro("Não foi possível enviar o arquivo. Verifique sua conexão.")
    } finally {
      setEnviando(false)
    }
  }

  function limpar() {
    setEnviado(null)
    setErro(null)
    setEscolhido(null)
  }

  return (
    <div className="space-y-2">
      <Label id={`upload-${campoUrl}`}>{rotulo}</Label>

      {enviado && (
        <>
          <input type="hidden" name={campoUrl} value={enviado.url} />
          <input type="hidden" name={campoNome} value={enviado.nome} />
          <input type="hidden" name={campoTipo} value={enviado.tipo} />
        </>
      )}

      {enviado ? (
        <div className="flex items-center gap-2 rounded-xl border border-linha bg-superficie-2 p-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-superficie">
            {enviado.tipo === "application/pdf" ? (
              <FileText className="size-4 text-texto-fraco" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={enviado.url}
                alt={enviado.nome}
                className="size-full object-cover"
              />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p
              className="truncate text-sm font-medium text-texto-forte"
              title={enviado.nome}
            >
              {enviado.nome}
            </p>
            <p className="flex items-center gap-1 text-xs text-texto-fraco">
              <Check className="size-3" /> enviado
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Remover arquivo"
            onClick={limpar}
          >
            <X className="size-4" />
          </Button>
        </div>
      ) : (
        <div className="flex min-w-0 items-center gap-3">
          {/* O campo nativo diz "Choose file" no idioma do navegador. */}
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            hidden
            onChange={(e) => {
              const arquivo = e.target.files?.[0]
              if (arquivo) aoEscolher(arquivo)
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!disponivel || enviando}
            aria-describedby={`upload-${campoUrl}`}
            onClick={() => inputRef.current?.click()}
          >
            {enviando ? <Loader2 className="animate-spin" /> : <Upload />}
            {enviando ? "Enviando…" : "Escolher arquivo"}
          </Button>
          <span className="min-w-0 truncate text-sm text-texto-fraco">
            {escolhido ?? "Nenhum arquivo escolhido"}
          </span>
        </div>
      )}

      {arquivoAtual && !enviado && (
        <p className="flex items-center gap-1.5 text-xs text-texto-fraco">
          <Upload className="size-3 shrink-0" />
          <span className="truncate" title={arquivoAtual}>
            Atual: {arquivoAtual}
          </span>
          <span className="shrink-0">— enviar outro substitui.</span>
        </p>
      )}
      {erro && <p className="text-xs font-medium text-destructive">{erro}</p>}
      {!disponivel && (
        <p className="text-xs text-destructive">
          Envio de arquivos indisponível no momento. Avise quem cuida do sistema.
        </p>
      )}
    </div>
  )
}
