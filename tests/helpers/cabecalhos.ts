import { AsyncLocalStorage } from "node:async_hooks"

/** Substitui "next/headers" nos testes (ver tests/setup.ts). */
let atuais = new Headers()
const principal = new Map<string, Cookie>()
const navegador = new AsyncLocalStorage<Map<string, Cookie>>()
const daVez = () => navegador.getStore() ?? principal

type Opcoes = {
  httpOnly?: boolean
  sameSite?: string
  secure?: boolean
  path?: string
  maxAge?: number
}
type Cookie = Opcoes & { name: string; value: string }

export function definirIp(ip: string) {
  atuais = new Headers({ "x-forwarded-for": ip })
}

export async function headers(): Promise<Headers> {
  return atuais
}

/** Cookies do navegador da vez, com as opções com que foram gravados. */
export async function cookies() {
  const jarra = daVez()
  return {
    get: (nome: string) => jarra.get(nome),
    getAll: () => [...jarra.values()],
    set: (name: string, value: string, opcoes: Opcoes = {}) => {
      jarra.set(name, { name, value, ...opcoes })
    },
    delete: ({ name }: { name: string }) => {
      jarra.delete(name)
    },
  }
}

/** Navegador novo, sem nenhum cookie. */
export function limparCookies() {
  daVez().clear()
}

/** Roda com cookies só seus, para gente diferente agir ao mesmo tempo. */
export function emOutroNavegador<T>(acao: () => Promise<T>): Promise<T> {
  return navegador.run(new Map(), acao)
}
