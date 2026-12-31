import type { NextConfig } from "next";

const CABECALHOS_DE_SEGURANCA = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // Só impede ser aberto em iframe; uma CSP completa de scripts fica para depois.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  // O navegador ignora fora de HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
];

const nextConfig: NextConfig = {
  // Não anuncia a tecnologia a quem procura versão com falha conhecida.
  poweredByHeader: false,
  // O next dev criaria um AGENTS.md na raiz a cada execução.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Em desenvolvimento o Next escreve no terminal os argumentos de cada server
  // action, e entre eles passam senhas.
  logging: { serverFunctions: false },
  async headers() {
    return [
      { source: "/:path*", headers: CABECALHOS_DE_SEGURANCA },
      // O endereço do acompanhamento é a chave do pedido. Vem depois para vencer.
      {
        source: "/pedido/:token*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
