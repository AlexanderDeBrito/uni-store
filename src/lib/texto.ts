/** Tira quebra de linha e caractere de controle: para nome e assunto. */
export function umaLinha(texto: string): string {
  return texto.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").trim()
}

const ENTIDADES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

export function escaparHtml(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ENTIDADES[c])
}
