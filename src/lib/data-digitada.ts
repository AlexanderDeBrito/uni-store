/**
 * Data como a pessoa digita ("dd/mm/aaaa", com ou sem " hh:mm") de um lado, e
 * como o servidor recebe ("aaaa-mm-dd", com ou sem "Thh:mm") do outro. É só
 * texto: fuso horário continua sendo assunto de `@/lib/data`.
 */

/** Põe as barras (e os dois-pontos) conforme se digita. */
export function mascararData(texto: string, comHora = false): string {
  const digitos = texto
    // "1/2/" vale como "01/02/".
    .replace(/^(\d)\//, "0$1/")
    .replace(/^(\d{2})\/(\d)\//, "$1/0$2/")
    .replace(/\D/g, "")
    .slice(0, comHora ? 12 : 8)
  const [dia, mes, ano, hora, minuto] = [
    digitos.slice(0, 2),
    digitos.slice(2, 4),
    digitos.slice(4, 8),
    digitos.slice(8, 10),
    digitos.slice(10),
  ]
  return (
    dia +
    (mes && `/${mes}`) +
    (ano && `/${ano}`) +
    (hora && ` ${hora}`) +
    (minuto && `:${minuto}`)
  )
}

/** Valor para o servidor, ou "" se está incompleto ou a data não existe. */
export function digitadaParaIso(texto: string, comHora = false): string {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/.exec(
    texto.trim()
  )
  if (!partes) return ""
  const [, dia, mes, ano, hora, minuto] = partes
  if (comHora !== (hora !== undefined)) return ""
  if (Number(ano) < 1900) return "" // "0026": ano digitado pela metade

  const iso = `${ano}-${mes}-${dia}`
  const data = new Date(`${iso}T00:00:00Z`)
  // 31/02 viraria 03/03 em silêncio.
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== iso) {
    return ""
  }
  if (!comHora) return iso
  if (Number(hora) > 23 || Number(minuto) > 59) return ""
  return `${iso}T${hora}:${minuto}`
}

/** O caminho de volta; "" para o que não estiver no formato. */
export function isoParaDigitada(iso: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?$/.exec(iso)
  if (!partes) return ""
  const [, ano, mes, dia, hora] = partes
  return `${dia}/${mes}/${ano}${hora ? ` ${hora}` : ""}`
}
