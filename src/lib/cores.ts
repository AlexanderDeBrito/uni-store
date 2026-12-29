import type { Prisma } from "@prisma/client"

type Tx = Prisma.TransactionClient

/** Apara e junta espaços: é como a cor digitada aparece na tela. */
export function limparCor(cor: string): string {
  return cor.trim().replace(/\s+/g, " ")
}

/** "Bordô", " bordo " e "BORDÔ" têm a mesma chave. Só para comparar. */
export function chaveDaCor(cor: string): string {
  return limparCor(cor)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
}

/**
 * Troca cada cor digitada pela grafia única dela. Cor nova fica registrada como
 * veio; se já houver variações com ela, vale a grafia mais usada nelas. Não
 * renomeia nada que já está gravado.
 */
export async function padronizarCores(
  tx: Tx,
  cores: string[]
): Promise<(cor: string) => string> {
  const digitadas = new Map<string, string>()
  for (const cor of cores) {
    const chave = chaveDaCor(cor)
    if (chave && !digitadas.has(chave)) digitadas.set(chave, limparCor(cor))
  }
  // Sempre na mesma ordem: dois cadastros simultâneos não travam um ao outro.
  const chaves = [...digitadas.keys()].sort()
  const buscar = () => tx.cor.findMany({ where: { chave: { in: chaves } } })

  let registradas = await buscar()
  if (registradas.length < chaves.length) {
    const emUso = await tx.variacao.groupBy({
      by: ["cor"],
      _count: true,
      orderBy: [{ _count: { cor: "desc" } }, { cor: "asc" }],
    })
    await tx.cor.createMany({
      data: chaves.map((chave) => ({
        chave,
        nome: limparCor(
          emUso.find((v) => chaveDaCor(v.cor) === chave)?.cor ??
            digitadas.get(chave) ??
            chave
        ),
      })),
      skipDuplicates: true,
    })
    registradas = await buscar()
  }

  const nomes = new Map(registradas.map((c) => [c.chave, c.nome]))
  return (cor) => nomes.get(chaveDaCor(cor)) ?? limparCor(cor)
}

/** Mesma cor (em qualquer grafia) e mesmo tamanho. A grafia idêntica vence. */
export function acharVariacao<V extends { cor: string; tamanho: string }>(
  variacoes: V[],
  { cor, tamanho }: { cor: string; tamanho: string }
): V | undefined {
  const candidatas = variacoes.filter(
    (v) => v.tamanho === tamanho && chaveDaCor(v.cor) === chaveDaCor(cor)
  )
  return candidatas.find((v) => v.cor === cor) ?? candidatas[0]
}
