import { db } from "@/lib/db"

export const dynamic = "force-dynamic"

/** Diagnóstico público: diz só se o banco responde. O detalhe fica no log. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`
    return Response.json({ db: "ok" })
  } catch (e) {
    console.error("[health]", e)
    return Response.json({ db: "erro" }, { status: 503 })
  }
}
