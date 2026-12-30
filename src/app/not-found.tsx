import { AvisoPublico, MolduraPublica } from "@/components/pedido/moldura-publica"

export const metadata = { title: "Página não encontrada — UNI STORE" }

export default function NaoEncontrada() {
  return (
    <MolduraPublica etiqueta="UNI STORE">
      <AvisoPublico
        titulo="Página não encontrada"
        texto="Confira se o endereço está completo."
      />
    </MolduraPublica>
  )
}
