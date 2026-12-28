/** Substitui "next/headers" nos testes (ver tests/setup.ts). */
let atuais = new Headers()

export function definirIp(ip: string) {
  atuais = new Headers({ "x-forwarded-for": ip })
}

export async function headers(): Promise<Headers> {
  return atuais
}
