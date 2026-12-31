/** Lançado no lugar do NEXT_REDIRECT, para o teste conferir o destino. */
export class RedirectDeTeste extends Error {
  constructor(readonly url: string) {
    super(`redirect(${url})`)
    this.name = "RedirectDeTeste"
  }
}

export class NotFoundDeTeste extends Error {
  constructor() {
    super("notFound()")
    this.name = "NotFoundDeTeste"
  }
}

export function redirect(url: string): never {
  throw new RedirectDeTeste(url)
}

export function notFound(): never {
  throw new NotFoundDeTeste()
}
