import type { TipoEmail } from "@prisma/client"
import { labelFormaPagamento } from "@/lib/constantes"
import { formatarDataHora } from "@/lib/data"
import { formatarBRL } from "@/lib/money"
import { resumirItens, type PedidoParaResumo } from "@/lib/pedido-resumo"
import { escaparHtml, umaLinha } from "@/lib/texto"

/** Textos dos e-mails do pedido do líder. Nada aqui envia; ver src/lib/email.ts. */

const TEXTOS: Record<
  TipoEmail,
  { assunto: string; titulo: string; quando: string; texto: string }
> = {
  RECEBIDO: {
    assunto: "Pedido recebido",
    titulo: "Recebemos o seu pedido",
    quando: "Recebido em",
    texto:
      "A equipe vai conferir. Enquanto ele não for aprovado e o prazo estiver aberto, você pode alterá-lo pelo mesmo link em que pediu.",
  },
  ATUALIZADO: {
    assunto: "Pedido alterado",
    titulo: "Registramos a alteração do seu pedido",
    quando: "Alterado em",
    texto: "Vale o resumo abaixo, que substitui o anterior.",
  },
  APROVADO: {
    assunto: "Pedido aprovado",
    titulo: "Seu pedido foi aprovado",
    quando: "Aprovado em",
    texto:
      "A partir de agora ele não pode mais ser alterado pelo link. Se precisar mudar algo, fale com a equipe.",
  },
  PRONTO: {
    assunto: "Pedido pronto para retirada",
    titulo: "Seu pedido está pronto para retirada",
    quando: "Pronto em",
    texto: "Combine a retirada com a equipe e informe o protocolo.",
  },
  ENTREGUE: {
    assunto: "Comprovante de entrega do pedido",
    titulo: "Seu pedido foi entregue",
    quando: "Entregue em",
    texto:
      "Este e-mail é o seu comprovante. Se algo não confere, responda à equipe com o protocolo.",
  },
  CANCELADO: {
    assunto: "Pedido cancelado",
    titulo: "Seu pedido foi cancelado",
    quando: "Cancelado em",
    texto: "Em caso de dúvida, fale com a equipe e informe o protocolo.",
  },
}

export function assuntoDoEmail(
  tipo: TipoEmail,
  pedido: { codigo: string; evento: { nome: string } }
): string {
  return umaLinha(
    `${TEXTOS[tipo].assunto} — ${pedido.codigo} — ${pedido.evento.nome}`
  ).slice(0, 200)
}

/**
 * Endereço do sistema para o link do e-mail. Vem da configuração, nunca do
 * cabeçalho Host, que quem faz a requisição escolhe. Sem ele o e-mail sai sem o
 * link.
 */
export function enderecoPublico(): string | null {
  const { AUTH_URL, DOMINIO } = process.env
  const endereco = AUTH_URL || (DOMINIO && `https://${DOMINIO}`)
  if (!endereco) return null
  try {
    const { origin, protocol } = new URL(endereco)
    return protocol === "https:" || protocol === "http:" ? origin : null
  } catch {
    return null
  }
}

/** Corpo do e-mail, em texto e em HTML, com o pedido como está agora. */
export function montarEmail(
  tipo: TipoEmail,
  pedido: PedidoParaResumo,
  ocorridoEm: Date
): { texto: string; html: string } {
  const { titulo, quando, texto } = TEXTOS[tipo]
  const { linhas, totalPecas, total } = resumirItens(pedido.itens)
  const entrega = tipo === "ENTREGUE"

  const dados: [string, string][] = [
    ["Protocolo", pedido.codigo],
    [quando, `${formatarDataHora(ocorridoEm)} (horário de Brasília)`],
    ["Campanha", pedido.evento.nome],
    [
      "Congregação",
      `${pedido.congregacao.nome} (${pedido.congregacao.setor.nome})`,
    ],
  ]
  if (tipo === "CANCELADO" && pedido.motivoCancelamento) {
    dados.push(["Motivo", pedido.motivoCancelamento])
  }
  if (!entrega && pedido.formaPagamento) {
    dados.push([
      "Pagamento pretendido",
      labelFormaPagamento(pedido.formaPagamento),
    ])
  }

  const itens = linhas.map((l) => ({
    descricao: l.descricao,
    quantidade: entrega
      ? l.entregue === l.quantidade
        ? `${l.quantidade} un.`
        : `${l.entregue ?? 0} de ${l.quantidade} un.`
      : `${l.quantidade} un.`,
  }))
  const pecas = entrega
    ? linhas.reduce((acc, l) => acc + (l.entregue ?? 0), 0)
    : totalPecas
  const totais = [`${pecas} ${pecas === 1 ? "peça" : "peças"}`]
  if (entrega) {
    if (pedido.venda) totais.push(`total pago ${formatarBRL(pedido.venda.total)}`)
  } else if (total !== null) {
    totais.push(`total estimado ${formatarBRL(total)}`)
  }

  const base = enderecoPublico()
  const link =
    base && pedido.tokenAcompanhamento
      ? `${base}/pedido/${pedido.tokenAcompanhamento}`
      : null
  const saudacao = `Olá, ${umaLinha(pedido.liderNome)}.`
  const rodape =
    "Mensagem automática da UNI STORE, enviada porque este e-mail foi usado para fazer um pedido."

  const e = escaparHtml
  return {
    texto: [
      saudacao,
      "",
      `${titulo}. ${texto}`,
      "",
      ...dados.map(([rotulo, valor]) => `${rotulo}: ${umaLinha(valor)}`),
      "",
      "Resumo:",
      ...itens.map((i) => `- ${umaLinha(i.descricao)}: ${i.quantidade}`),
      `Total: ${totais.join(", ")}`,
      ...(link
        ? ["", `Acompanhe o pedido (link só seu, não repasse): ${link}`]
        : []),
      "",
      rodape,
      "",
    ].join("\n"),
    html: `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>${e(titulo)}</title></head>
<body style="margin:0;padding:24px;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#171717;">
<div style="max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e5e5e5;">
<h1 style="margin:0 0 16px;font-size:20px;">${e(titulo)}</h1>
<p style="margin:0 0 8px;font-size:15px;line-height:1.5;">${e(saudacao)}</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5;">${e(texto)}</p>
<table role="presentation" style="width:100%;border-collapse:collapse;font-size:14px;">
${dados
  .map(
    ([rotulo, valor]) =>
      `<tr><td style="padding:4px 12px 4px 0;color:#525252;vertical-align:top;">${e(rotulo)}</td><td style="padding:4px 0;font-weight:bold;">${e(valor)}</td></tr>`
  )
  .join("\n")}
</table>
<h2 style="margin:24px 0 8px;font-size:16px;">Resumo</h2>
<table style="width:100%;border-collapse:collapse;font-size:14px;">
${itens
  .map(
    (i) =>
      `<tr><td style="padding:6px 12px 6px 0;border-bottom:1px solid #e5e5e5;">${e(i.descricao)}</td><td style="padding:6px 0;border-bottom:1px solid #e5e5e5;text-align:right;white-space:nowrap;">${e(i.quantidade)}</td></tr>`
  )
  .join("\n")}
</table>
<p style="margin:12px 0 0;font-size:14px;font-weight:bold;text-align:right;">${e(totais.join(", "))}</p>
${
  link
    ? `<p style="margin:24px 0 0;font-size:14px;line-height:1.5;"><a href="${e(link)}" style="color:#171717;font-weight:bold;">Acompanhar o pedido</a><br>O link é só seu: quem tiver o endereço vê o pedido.</p>`
    : ""
}
<p style="margin:24px 0 0;font-size:12px;color:#737373;">${e(rodape)}</p>
</div>
</body>
</html>
`,
  }
}
