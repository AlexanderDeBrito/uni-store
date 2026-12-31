"use client"

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { ArrowLeft, ArrowRight, Check } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import type { PassoOnboarding } from "@/lib/onboarding"
import { posicionar, type Caixa } from "@/lib/onboarding-posicao"
import { encerrarOnboarding } from "@/server/onboarding"

const RAIO = 14
const TOPO_LIVRE = 64 // cabeçalho fixo do celular

/** Primeiro alvo visível: o menu lateral some no celular, e o do celular no computador. */
function acharAlvo(alvos: string[]): Element | null {
  for (const nome of alvos) {
    for (const el of document.querySelectorAll(`[data-tour="${nome}"]`)) {
      if (el.getClientRects().length > 0) return el
    }
  }
  return null
}

/** A tela inteira menos o destaque. Sempre os mesmos comandos, para o CSS animar. */
function recorte({ x, y, largura, altura }: Caixa): string {
  const r = Math.min(RAIO, largura / 2, altura / 2)
  const [d, b] = [x + largura, y + altura]
  return (
    `path(evenodd, "M0 0H10000V10000H0Z M${x + r} ${y}H${d - r}Q${d} ${y} ${d} ${y + r}` +
    `V${b - r}Q${d} ${b} ${d - r} ${b}H${x + r}Q${x} ${b} ${x} ${b - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z")`
  )
}

/**
 * Passo a passo sobre as telas de verdade: escurece e desfoca tudo, menos o que
 * está sendo explicado. Abre sozinho até a pessoa concluir ou pular, e de novo
 * quando ela pede (REABRIR_ONBOARDING).
 */
export function Onboarding({
  passos,
  pendente,
}: {
  /** Já filtrados pelo papel, no servidor (ver montarOnboarding). */
  passos: PassoOnboarding[]
  pendente: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const pediu = useSearchParams().get("onboarding") === "1"
  const [aberto, setAberto] = useState(pendente && pathname === "/dashboard")
  const [indice, setIndice] = useState(0)
  const [salvando, iniciar] = useTransition()

  const fundo = useRef<HTMLDivElement>(null)
  const anel = useRef<HTMLButtonElement>(null)
  const cartao = useRef<HTMLDivElement>(null)
  const avancarRef = useRef<HTMLButtonElement>(null)

  const passo = passos[indice]
  const ultimo = indice === passos.length - 1

  if (pediu && !aberto) {
    setIndice(0)
    setAberto(true)
  }
  useEffect(() => {
    if (pediu) router.replace("/dashboard")
  }, [pediu, router])

  // Pela tela em que se está, não pelo clique: quem avança depressa muda de passo
  // antes de a tela anterior chegar.
  useEffect(() => {
    if (aberto && passo.rota !== pathname) router.replace(passo.rota)
  }, [aberto, passo.rota, pathname, router])

  const proximaRota = passos[indice + 1]?.rota
  useEffect(() => {
    if (aberto && proximaRota) router.prefetch(proximaRota)
  }, [aberto, proximaRota, router])

  // Mede e desenha direto no DOM: acompanha rolagem, giro da tela e conteúdo que
  // chega depois sem renderizar de novo.
  useLayoutEffect(() => {
    if (!aberto) return
    let alvo: Element | null = null

    function desenhar() {
      if (!fundo.current || !anel.current || !cartao.current) return
      const tela = {
        largura: document.documentElement.clientWidth,
        altura: window.innerHeight,
      }
      const r = alvo?.getBoundingClientRect()
      const lugar = posicionar(
        r ? { x: r.x, y: r.y, largura: r.width, altura: r.height } : null,
        {
          largura: cartao.current.offsetWidth,
          altura: cartao.current.offsetHeight,
        },
        tela
      )
      const buraco = lugar.destaque ?? {
        x: tela.largura / 2,
        y: tela.altura / 2,
        largura: 0,
        altura: 0,
      }
      fundo.current.style.clipPath = recorte(buraco)
      anel.current.style.transform = `translate(${buraco.x}px, ${buraco.y}px)`
      anel.current.style.width = `${buraco.largura}px`
      anel.current.style.height = `${buraco.altura}px`
      anel.current.style.opacity = lugar.destaque ? "1" : "0"
      anel.current.style.pointerEvents = lugar.destaque ? "" : "none"
      cartao.current.style.transform = `translate(${lugar.cartao.x}px, ${lugar.cartao.y}px)`
    }

    function procurar() {
      if (alvo?.isConnected && alvo.getClientRects().length > 0) return
      // Na troca de tela o passo já mudou e a página antiga ainda está ali.
      alvo = pathname === passo.rota ? acharAlvo(passo.alvos) : null
      if (alvo) {
        const { top, bottom } = alvo.getBoundingClientRect()
        const livre = window.innerHeight - (cartao.current?.offsetHeight ?? 0) - 40
        if (top < TOPO_LIVRE || bottom > livre) {
          alvo.scrollIntoView({ block: "start" })
        }
      }
    }

    function atualizar() {
      procurar()
      desenhar()
    }

    atualizar()
    const mudancas = new MutationObserver(atualizar)
    mudancas.observe(document.body, { childList: true, subtree: true })
    const tamanhos = new ResizeObserver(desenhar)
    tamanhos.observe(document.body)
    if (cartao.current) tamanhos.observe(cartao.current)
    window.addEventListener("resize", atualizar)
    window.addEventListener("scroll", desenhar, true)
    return () => {
      mudancas.disconnect()
      tamanhos.disconnect()
      window.removeEventListener("resize", atualizar)
      window.removeEventListener("scroll", desenhar, true)
    }
  }, [aberto, passo, pathname])

  function irPara(novo: number) {
    if (novo >= 0 && novo < passos.length) setIndice(novo)
  }

  function encerrar(fim: "concluido" | "pulado") {
    if (salvando) return
    iniciar(async () => {
      const salvou = await encerrarOnboarding(fim).then(
        (r) => r.ok,
        () => false
      )
      if (!salvou) {
        toast.error("Não deu para salvar. O onboarding pode abrir de novo.")
      }
      setAberto(false)
      if (pathname !== "/dashboard") router.push("/dashboard")
    })
  }

  const avancar = () => (ultimo ? encerrar("concluido") : irPara(indice + 1))

  return (
    // Esc só fecha por agora: quem não quer mais usa "Pular onboarding".
    <DialogPrimitive.Root
      open={aberto}
      onOpenChange={setAberto}
      disablePointerDismissal
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Popup
          initialFocus={avancarRef}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" && !ultimo) irPara(indice + 1)
            if (e.key === "ArrowLeft") irPara(indice - 1)
          }}
          className="fixed inset-0 z-50 overflow-hidden outline-none data-closed:animate-out data-closed:duration-200 data-closed:fade-out-0"
        >
          <div
            ref={fundo}
            aria-hidden="true"
            className="absolute inset-0 animate-in bg-neutral-950/60 backdrop-blur-[5px] transition-[clip-path] duration-(--tempo-tour) ease-(--curva-tour) fade-in-0 motion-reduce:transition-none"
          />
          {/* Tocar no próprio destaque também avança. */}
          <button
            ref={anel}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={avancar}
            className="group/anel absolute top-0 left-0 cursor-pointer transition-[transform,width,height,opacity] duration-(--tempo-tour) ease-(--curva-tour) motion-reduce:transition-none"
          >
            <span
              key={indice}
              className="anel-tour absolute inset-0 rounded-[14px] ring-2 ring-primary transition-shadow group-hover/anel:ring-4"
            />
          </button>

          <div
            ref={cartao}
            className="absolute top-0 left-0 w-[min(22rem,calc(100vw-1.5rem))] transition-transform duration-(--tempo-tour) ease-(--curva-tour) motion-reduce:transition-none"
          >
            <div className="animate-in overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-2xl ring-1 ring-foreground/10 duration-(--tempo-tour) fade-in-0 zoom-in-95 motion-reduce:animate-none">
              <div
                role="progressbar"
                aria-label="Andamento do onboarding"
                aria-valuemin={1}
                aria-valuemax={passos.length}
                aria-valuenow={indice + 1}
                className="h-1.5 bg-muted"
              >
                <div
                  className="h-full origin-left bg-primary transition-transform duration-(--tempo-tour) ease-(--curva-tour) motion-reduce:transition-none"
                  style={{ transform: `scaleX(${(indice + 1) / passos.length})` }}
                />
              </div>
              <div className="p-5">
                <div aria-live="polite">
                  <div
                    key={indice}
                    className="animate-in duration-(--tempo-tour) fade-in-0 slide-in-from-right-6 motion-reduce:animate-none"
                  >
                    <p className="text-xs font-semibold text-muted-foreground">
                      Passo {indice + 1} de {passos.length}
                    </p>
                    <DialogPrimitive.Title className="mt-1.5 text-lg leading-snug font-bold text-texto-forte">
                      {passo.titulo}
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Description className="mt-2 text-sm leading-relaxed text-texto-medio">
                      {passo.texto}
                    </DialogPrimitive.Description>
                  </div>
                </div>

                <div className="mt-5 flex gap-2">
                  {indice > 0 && (
                    <Button
                      variant="outline"
                      className="h-11 rounded-xl px-4"
                      disabled={salvando}
                      onClick={() => irPara(indice - 1)}
                    >
                      <ArrowLeft /> Voltar
                    </Button>
                  )}
                  <Button
                    ref={avancarRef}
                    className="h-11 flex-1 rounded-xl"
                    disabled={salvando}
                    onClick={avancar}
                  >
                    {indice === 0 ? "Começar" : ultimo ? "Concluir" : "OK, próximo"}
                    {ultimo ? <Check /> : <ArrowRight />}
                  </Button>
                </div>
                {!ultimo && (
                  <Button
                    variant="ghost"
                    className="mt-1 h-11 w-full rounded-xl text-muted-foreground"
                    disabled={salvando}
                    onClick={() => encerrar("pulado")}
                  >
                    Pular onboarding
                  </Button>
                )}
              </div>
            </div>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}