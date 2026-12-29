"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

/**
 * Avisa antes de perder o que foi digitado: ao fechar ou recarregar a página
 * (aviso do navegador) e ao clicar em qualquer link interno.
 *
 * Não cobre o botão voltar do navegador nem o "Sair": o App Router não deixa
 * cancelar o primeiro, e o segundo é um envio de formulário.
 */
export function AvisoSaida({ ativo }: { ativo: boolean }) {
  const router = useRouter()
  const [destino, setDestino] = useState<HTMLAnchorElement | null>(null)
  const liberado = useRef(false)

  useEffect(() => {
    if (!ativo) return

    function aoDescarregar(e: BeforeUnloadEvent) {
      e.preventDefault()
    }
    // Na captura da window: roda antes do <Link> do Next.
    function aoClicar(e: MouseEvent) {
      if (liberado.current) return
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
        return
      }
      const link = e.target instanceof Element ? e.target.closest("a") : null
      if (!link?.href || link.hasAttribute("download")) return
      if (link.target && link.target !== "_self") return
      const url = new URL(link.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname) return

      e.preventDefault()
      e.stopPropagation()
      setDestino(link)
    }

    window.addEventListener("beforeunload", aoDescarregar)
    window.addEventListener("click", aoClicar, true)
    return () => {
      window.removeEventListener("beforeunload", aoDescarregar)
      window.removeEventListener("click", aoClicar, true)
    }
  }, [ativo])

  function sair() {
    if (!destino) return
    setDestino(null)
    // Refaz o clique original: é ele que também fecha o menu do celular.
    if (destino.isConnected) {
      liberado.current = true
      destino.click()
      liberado.current = false
    } else {
      const { pathname, search, hash } = new URL(destino.href)
      router.push(pathname + search + hash)
    }
  }

  return (
    <AlertDialog
      open={destino !== null}
      onOpenChange={(aberto) => !aberto && setDestino(null)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Sair sem salvar?</AlertDialogTitle>
          <AlertDialogDescription>
            O que você preencheu nesta tela ainda não foi salvo e será perdido.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Continuar aqui</AlertDialogCancel>
          <Button variant="destructive" onClick={sair}>
            Sair sem salvar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
