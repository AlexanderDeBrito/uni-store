import { z } from "zod"

// Regra sem mensagem própria responderia em inglês na tela.
z.config(z.locales.pt())

export { z }
