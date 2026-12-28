import { DefaultSession } from "next-auth"

declare module "next-auth" {
  interface User {
    versaoSessao?: number
  }
  interface Session {
    user: {
      id: string
      /** Ausente em sessões anteriores aos papéis: elas deixam de valer. */
      versaoSessao?: number
    } & DefaultSession["user"]
  }
}
