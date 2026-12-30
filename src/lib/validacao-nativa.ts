/** O que interessa de um campo que o navegador recusou. */
export type CampoRecusado = {
  validity: Partial<ValidityState>
  type: string
  min?: string
  max?: string
  minLength?: number
  maxLength?: number
}

/**
 * Texto em português para a recusa do próprio navegador, que fala o idioma
 * dele ("Please fill out this field") e não o da página.
 */
export function mensagemDoCampo(campo: CampoRecusado): string {
  const { validity: v, type } = campo
  if (v.valueMissing) {
    if (type === "checkbox") return "Marque esta opção."
    if (type.startsWith("select")) return "Escolha uma opção."
    return "Preencha este campo."
  }
  if (v.badInput) return "Digite um número."
  if (v.typeMismatch) {
    return type === "email" ? "Digite um e-mail válido." : "Endereço inválido."
  }
  if (v.tooShort) return `Use pelo menos ${campo.minLength} caracteres.`
  if (v.tooLong) return `Use no máximo ${campo.maxLength} caracteres.`
  if (v.rangeUnderflow) return `O mínimo é ${campo.min}.`
  if (v.rangeOverflow) return `O máximo é ${campo.max}.`
  if (v.stepMismatch) return "Use um número inteiro."
  return "Valor inválido."
}
