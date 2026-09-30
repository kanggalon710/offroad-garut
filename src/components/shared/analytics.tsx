import Script from "next/script";

import { env } from "@/env";

/**
 * Pemuat GA4. Tidak merender apa pun kalau NEXT_PUBLIC_GA_ID kosong,
 * jadi dev dan staging tidak mengirim data. `afterInteractive` supaya
 * skrip analitik tidak pernah bersaing dengan konten pada muatan awal.
 *
 * IP dianonimkan dan tidak ada data pribadi yang dikirim: peristiwa yang
 * dilacak (lihat src/lib/analytics.ts) hanya nama paket dan nilai booking.
 */
export function Analytics() {
  const gaId = env.NEXT_PUBLIC_GA_ID;
  if (!gaId) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${gaId}', { anonymize_ip: true });
        `}
      </Script>
    </>
  );
}
