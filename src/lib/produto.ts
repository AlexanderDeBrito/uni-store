import type { CategoriaProduto } from "@prisma/client"

export const CATEGORIAS: {
  value: CategoriaProduto
  label: string
  descricao: string
  usaModelo: "obrigatorio" | "opcional" | "nao"
  usaVariacoes: boolean
  /** Fora do cadastro novo; os produtos que já existem seguem valendo. */
  soAntigos?: boolean
}[] = [
  {
    value: "VESTUARIO",
    label: "Vestuário",
    descricao: "Camisas, casacos, calças",
    usaModelo: "obrigatorio",
    usaVariacoes: true, // cor + tamanho + quantidade
  },
  {
    value: "ACESSORIO",
    label: "Acessórios",
    descricao: "Pulseiras, bonés, bottons, chaveiros",
    usaModelo: "obrigatorio",
    usaVariacoes: false, // cor opcional, quantidade única
  },
  {
    value: "INSTITUCIONAL",
    label: "Institucional",
    descricao: "Livros, devocionais, bíblias",
    usaModelo: "nao",
    usaVariacoes: false,
    soAntigos: true,
  },
  {
    value: "ALIMENTO",
    label: "Alimentos",
    descricao: "Água, refrigerante, café, chocolate quente",
    usaModelo: "nao",
    usaVariacoes: false,
    soAntigos: true,
  },
]

/** As que aparecem ao cadastrar um produto. */
export const CATEGORIAS_DE_CADASTRO = CATEGORIAS.filter((c) => !c.soAntigos)

export function categoria(value: string) {
  return CATEGORIAS.find((c) => c.value === value)
}

export function labelCategoria(value: string): string {
  return categoria(value)?.label ?? value
}

/** Rótulo curto da variação para listas e selects. */
export function descreverVariacao(v: {
  cor: string
  tamanho: string
}): string {
  const partes = [v.cor, v.tamanho].filter(Boolean)
  return partes.length > 0 ? partes.join(" — ") : "Padrão"
}
