import type { NextConfig } from "next";

// Host del proyecto de Supabase, para permitirlo explícitamente en la CSP
// (fetch + websocket de Realtime) sin abrir connect-src a cualquier origen.
function supabaseHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").host;
  } catch {
    return "";
  }
}

function buildCsp(): string {
  const host = supabaseHost();
  const directives = [
    "default-src 'self'",
    `connect-src 'self'${host ? ` https://${host} wss://${host}` : ""}`,
    "img-src 'self' data: blob:",
    // 'unsafe-inline' en style-src: la app usa style={{...}} inline en
    // muchos componentes (p. ej. fontFamily). Sacarlo requeriría migrar
    // esos estilos a clases de Tailwind/CSS — lo dejamos documentado como
    // mejora futura en vez de romper la UI a ciegas.
    "style-src 'self' 'unsafe-inline'",
    // Nada de 'unsafe-inline' ni 'unsafe-eval' en script-src en
    // producción — Next.js App Router no necesita scripts inline para
    // esta app. En dev, Next usa eval para el refresh rápido.
    `script-src 'self'${process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : ""}`,
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  return directives.join("; ");
}

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: buildCsp() },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Solo tiene efecto real servido por HTTPS (Vercel/producción lo
          // hace automático); no molesta en dev por HTTP, el navegador la
          // ignora ahí.
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ];
  },
};

export default nextConfig;

// NOTA: esta CSP es un punto de partida razonable, no una garantía. No
// pudimos probarla contra un build real desplegado (sin credenciales de
// Supabase ni navegador en este entorno). Antes de confiar en ella:
//   1. Corre `npm run build && npm start` y navega la app con la consola
//      del navegador abierta, revisando errores de "Content-Security-Policy".
//   2. Presta especial atención a recharts, lucide-react y xlsx — si
//      alguno inyecta estilos o scripts de forma que la CSP bloquee, vas a
//      verlo ahí, no como error de compilación.
//   3. Si agregas analytics, un chat widget u otro script de terceros más
//      adelante, vas a necesitar sumar su dominio a script-src/connect-src.
