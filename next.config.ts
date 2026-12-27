import type { NextConfig } from "next";

// Tanpa CSP dengan sengaja: Midtrans Snap dan Google Analytics memuat skrip
// dari domain pihak ketiga, dan CSP yang salah akan memutus pembayaran.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.r2.dev",
      },
    ],
  },
  experimental: {
    optimizePackageImports: ["lucide-react", "date-fns"],
    // cPanel RLIMIT_AS ketat: 1 CPU worker saja agar SWC tidak spawn banyak proses
    cpus: 1,
  },
  // Production build di cPanel tidak memasang devDependencies (eslint, typescript, @types/*)
  // Typecheck & lint sudah lulus di CI/lokal. Abaikan saat build production.
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  // Kurangi memori SWC di shared hosting: disable SWC minify, batasi worker
  swcMinify: false,
  // Turbopack tidak dipakai (--no-turbopack tidak valid di Next 15), tapi pastikan webpack worker terbatas
  // Environment variable di deploy script sudah handle NODE_OPTIONS heap size
};

export default nextConfig;
