/**
 * Converte "YYYY-MM-DD" de um <input type="date"> em Date no fuso local.
 *
 * `new Date("2026-08-15")` é interpretado como meia-noite UTC, o que no Brasil
 * (UTC-3) exibe o dia anterior. Acrescentar a hora força a leitura local.
 */
export function parseDataLocal(valor: string, fimDoDia = false): Date | null {
  if (!valor) return null
  const sufixo = fimDoDia ? "T23:59:59.999" : "T00:00:00"
  const data = new Date(`${valor}${sufixo}`)
  return Number.isNaN(data.getTime()) ? null : data
}

/** "28/12/2026" de um dia gravado por parseDataLocal (evento, prazo, pedido). */
export function formatarData(data: Date): string {
  return data.toLocaleDateString("pt-BR")
}

/** O caminho de volta do parseDataLocal: "YYYY-MM-DD", ou "" sem data. */
export function paraCampoData(data: Date | null): string {
  return data ? data.toLocaleDateString("sv-SE") : ""
}

const DATA_HORA = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
})

/** "28/12/2026, 14:30" no horário de Brasília, onde quer que o servidor rode. */
export function formatarDataHora(data: Date): string {
  return DATA_HORA.format(data)
}

/** "28/12/2026": o dia em Brasília de um instante (venda, movimentação). */
export function formatarDiaDoInstante(data: Date): string {
  return data.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
}

/** Hoje em Brasília, como "YYYY-MM-DD" (o formato do <input type="date">). */
export function diaDeHoje(): string {
  return new Date().toLocaleDateString("sv-SE", {
    timeZone: "America/Sao_Paulo",
  })
}

/** Começo do dia de hoje, comparável com as datas gravadas por parseDataLocal. */
export function inicioDeHoje(): Date {
  return parseDataLocal(diaDeHoje()) as Date
}

/** Instante em que um dia "YYYY-MM-DD" passa por esta hora em Brasília. */
export function horaDeBrasilia(dia: string, hora: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null
  const data = new Date(`${dia}T${hora}-03:00`)
  return Number.isNaN(data.getTime()) ? null : data
}

/** Valor de um <input type="datetime-local"> lido como horário de Brasília. */
export function deCampoDataHora(valor: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor)) return null
  return horaDeBrasilia(valor.slice(0, 10), `${valor.slice(11)}:00`)
}

/** O caminho de volta: "YYYY-MM-DDTHH:mm" em Brasília, ou "" sem data. */
export function paraCampoDataHora(data: Date | null): string {
  if (!data) return ""
  return data
    .toLocaleString("sv-SE", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    })
    .replace(" ", "T")
}
