import { headers } from "next/headers"
import { ErroDeNegocio } from "@/lib/erros"
import {
  LIMITE_ENVIO_PUBLICO,
  chaveLimite,
  consumirTentativa,
  obterIp,
} from "@/lib/limite-tentativas"

/** Proteções comuns aos formulários públicos (reserva e pedido do líder). */

export const MUITOS_ENVIOS =
  "Muitos envios em pouco tempo. Aguarde alguns minutos e tente novamente."

/** Conta um envio deste IP para este evento; false quando passou do limite. */
export async function podeEnviar(eventoId: string): Promise<boolean> {
  const ip = obterIp(await headers())
  return consumirTentativa(
    chaveLimite("envio", ip, eventoId),
    LIMITE_ENVIO_PUBLICO
  )
}

/** Mensagem segura para o visitante; o detalhe do inesperado fica só no log. */
export function mensagemPublica(erro: unknown, contexto: string): string {
  if (erro instanceof ErroDeNegocio) return erro.message
  console.error(`[${contexto}]`, erro)
  return "Não foi possível enviar. Tente novamente."
}
