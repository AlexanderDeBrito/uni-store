import { redirect } from "next/navigation"
import { obterUsuarioAtual } from "@/lib/auth"

export default async function Home() {
  redirect((await obterUsuarioAtual()) ? "/dashboard" : "/login")
}
