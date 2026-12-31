import type { Metadata } from "next"
import { headers } from "next/headers"
import {
  AvisoPublico,
  MolduraPublica,
} from "@/components/pedido/moldura-publica"
import { ResumoDoPedido } from "@/components/pedido/resumo-pedido"
import { acompanharPedido } from "@/lib/acompanhamento"

export const dynamic = "force-dynamic"

// O endereço é a chave do pedido: não vai para buscador nem para outro site.
export const metadata: Metadata = {
  title: "Acompanhar pedido — UNI STORE",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
}

export default async function AcompanharPedidoPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const pedido = await acompanharPedido(token, await headers())

  if (pedido === "MUITAS_TENTATIVAS") {
    return (
      <MolduraPublica etiqueta="Acompanhar pedido">
        <AvisoPublico
          titulo="Muitas tentativas"
          texto="Aguarde alguns minutos e abra o link de novo."
        />
      </MolduraPublica>
    )
  }
  if (!pedido) {
    return (
      <MolduraPublica etiqueta="Acompanhar pedido">
        <AvisoPublico
          titulo="Pedido não encontrado"
          texto="Confira se o endereço está completo, igual ao do e-mail."
        />
      </MolduraPublica>
    )
  }
  return (
    <MolduraPublica etiqueta="Acompanhar pedido" titulo={pedido.campanha}>
      <div className="rounded-2xl bg-white p-6">
        <ResumoDoPedido pedido={pedido} />
      </div>
    </MolduraPublica>
  )
}
