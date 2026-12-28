import { Inter } from "next/font/google"
import { redirect } from "next/navigation"
import { obterUsuarioAtual } from "@/lib/auth"
import { MarcaUni } from "@/components/layout/marca-uni"
import { LoginForm } from "./login-form"

export const metadata = { title: "Entrar — UNI STORE" }

// Escopada a esta tela: o resto do app segue em Barlow.
const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "900"],
})

/** Textura de "STORE" repetido atrás da marca. */
function TexturaStore() {
  return (
    <svg
      className="absolute inset-0 size-full"
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <pattern
          id="storePattern"
          x="0"
          y="0"
          width="340"
          height="130"
          patternUnits="userSpaceOnUse"
        >
          <text
            x="0"
            y="108"
            fontFamily={inter.style.fontFamily}
            fontSize="108"
            fontWeight="900"
            letterSpacing="8"
            fill="rgba(255,255,255,0.075)"
          >
            STORE
          </text>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#storePattern)" />
    </svg>
  )
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ aviso?: string }>
}) {
  // Consulta o banco: confiar só no cookie faria quem foi revogado ficar
  // indo e voltando entre /login e /dashboard.
  if (await obterUsuarioAtual()) redirect("/dashboard")
  const { aviso } = await searchParams

  return (
    <main className={`flex min-h-screen flex-col lg:flex-row ${inter.className}`}>
      {/* Painel de marca — 55% no desktop, escondido no celular. */}
      <div className="relative hidden overflow-hidden bg-primary lg:flex lg:w-[55%] lg:flex-col lg:items-center lg:justify-center lg:gap-7">
        <TexturaStore />
        {/* Vinheta radial: acende o centro e escurece as bordas. */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 52% 58% at 50% 48%, rgba(255,130,1,0.92) 0%, rgba(255,130,1,0.72) 38%, rgba(200,95,10,0.18) 70%, rgba(180,80,0,0.55) 100%)",
          }}
        />
        <div className="relative z-10 flex w-[40%] flex-col items-center gap-7">
          <MarcaUni className="w-full text-white drop-shadow-[0_0_40px_rgba(0,0,0,0.18)]" />
          <span className="text-[15px] tracking-[0.22em] text-white/90 uppercase">
            Painel administrativo
          </span>
        </div>
      </div>

      {/* Painel do formulário — 45% no desktop. */}
      <div className="flex flex-1 items-center justify-center bg-[#0D0D0D] px-6 py-12 lg:w-[45%]">
        <div className="flex w-full max-w-[400px] flex-col items-center">
          <MarcaUni className="mb-8 w-32 text-primary lg:hidden" />

          <h1 className="text-center text-[28px] leading-none font-semibold tracking-[0.25em] text-white uppercase">
            UNI STORE
          </h1>
          <p className="mt-2.5 text-center text-[11px] tracking-[0.30em] text-[#8A8A8A] uppercase">
            Simplicidade &amp; Profundidade
          </p>

          {aviso === "senha-alterada" && (
            <p
              role="status"
              className="mt-8 -mb-4 text-center text-sm font-medium text-primary"
            >
              Senha alterada. Entre de novo.
            </p>
          )}

          <LoginForm />

          <p className="mt-7 text-center text-xs tracking-[0.02em] text-[#8A8A8A]">
            Esqueceu a senha? Peça a um administrador para redefinir.
          </p>
          <p className="mt-2 text-center text-xs tracking-[0.02em] text-[#5A5A5A]">
            Acesso restrito à equipe
          </p>
        </div>
      </div>
    </main>
  )
}
