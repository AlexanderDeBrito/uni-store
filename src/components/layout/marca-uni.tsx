import { cn } from "@/lib/utils"

/**
 * Logotipo "UNI" da tela de entrada.
 *
 * É o desenho do mockup — letras U, N e I geométricas de hastes arredondadas —
 * e não o símbolo do arquivo oficial da marca (aquele tem três hastes, sem o
 * diagonal do N). Foi escolha do cliente manter este traçado.
 *
 * Herda a cor do texto, então funciona sobre qualquer fundo.
 */
export function MarcaUni({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 480 320"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="UNI"
      className={cn("block", className)}
    >
      {/* U */}
      <rect x="10" y="10" width="72" height="220" rx="36" />
      <rect x="118" y="10" width="72" height="220" rx="36" />
      <rect x="10" y="158" width="180" height="72" rx="36" />

      {/* N */}
      <rect x="220" y="10" width="72" height="230" rx="36" />
      <rect x="328" y="10" width="72" height="230" rx="36" />
      <polygon points="220,10 292,10 400,240 328,240" />

      {/* I */}
      <rect x="418" y="10" width="52" height="230" rx="26" />
      <rect x="398" y="10" width="92" height="52" rx="26" />
      <rect x="398" y="188" width="92" height="52" rx="26" />
    </svg>
  )
}
