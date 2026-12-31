import { NextResponse, type NextRequest } from "next/server"

/**
 * Segunda camada: sem cookie de sessão, rota interna nem chega a renderizar.
 *
 * Não consulta o banco nem valida o cookie — quem decide de verdade são `exigir`
 * e `exigirNaAction` (src/lib/auth.ts), em cada página e em cada action.
 */

const PUBLICAS = ["/r/", "/solicitacao/", "/pedido/", "/api/auth/"]
const COOKIE_DE_SESSAO = /^(__Secure-)?authjs\.session-token(\.\d+)?$/

function ehPublica({ nextUrl, method }: NextRequest): boolean {
  const { pathname } = nextUrl
  if (pathname === "/login" || pathname === "/api/health") return true
  if (pathname.startsWith("/api/arquivos/")) {
    return method === "GET" || method === "HEAD"
  }
  return PUBLICAS.some((prefixo) => pathname.startsWith(prefixo))
}

export function proxy(request: NextRequest) {
  const temSessao = request.cookies
    .getAll()
    .some(({ name }) => COOKIE_DE_SESSAO.test(name))
  if (temSessao || ehPublica(request)) return NextResponse.next()

  // Server action: a própria action barra e redireciona do jeito que o Next
  // entende. Barrar aqui não protegeria nada (ela pode ser enviada a qualquer
  // rota, inclusive pública) e quebraria a tela de quem saiu em outra aba.
  if (request.method === "POST" && request.headers.has("next-action")) {
    return NextResponse.next()
  }
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ erro: "Não autorizado" }, { status: 401 })
  }
  return NextResponse.redirect(new URL("/login", request.url), 303)
}

export const config = {
  // Fora: arquivos do Next e os estáticos de public/.
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|brand/|[^/]+\\.svg$).*)",
  ],
}
