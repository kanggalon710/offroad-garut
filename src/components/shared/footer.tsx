/* Ikon brand (Instagram, Facebook, Youtube) ditandai deprecated oleh lucide
   tapi masih dirilis di versi yang dipakai project ini. Aturan project
   mengunci ikon ke lucide-react saja, jadi ini tetap pilihan terbaik sampai
   lucide benar-benar mencabutnya. */
import {
  Clock,
  Facebook,
  Globe,
  Instagram,
  MapPin,
  Mountain,
  Phone,
  Youtube,
} from "lucide-react";
import Link from "next/link";

import { Container } from "@/components/shared/container";
import { bacaPengaturanSitus } from "@/lib/pengaturan-situs";
import { site } from "@/lib/site";

/**
 * Label dan ikon profil sosial diturunkan dari hostname URL `sameAs` yang
 * diisi pengelola di halaman /seo. Sumbernya satu dengan data terstruktur
 * LocalBusiness, jadi tautan di footer dan di JSON-LD tidak bisa berbeda.
 */
function profilSosial(url: string) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host.includes("instagram.com"))
      return { label: "Instagram", Icon: Instagram };
    if (host.includes("facebook.com"))
      return { label: "Facebook", Icon: Facebook };
    if (host.includes("youtube.com") || host.includes("youtu.be"))
      return { label: "YouTube", Icon: Youtube };
    if (host.includes("tiktok.com")) return { label: "TikTok", Icon: Globe };
    if (host.includes("google.com") || host.includes("g.page"))
      return { label: "Google Maps", Icon: MapPin };
    return { label: host, Icon: Globe };
  } catch {
    return null;
  }
}

/* Target sentuh 44px lewat tinggi elemen yang diklik, bukan margin. */
const KELAS_TAUTAN =
  "inline-flex min-h-11 items-center gap-2 hover:text-primary";

export async function Footer() {
  const pengaturan = await bacaPengaturanSitus();
  const sosial = pengaturan.sameAs
    .map((url) => ({ url, profil: profilSosial(url) }))
    .filter(
      (item): item is { url: string; profil: NonNullable<ReturnType<typeof profilSosial>> } =>
        item.profil !== null,
    );

  return (
    <footer className="border-t border-border bg-surface">
      <Container className="py-12">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="flex items-center gap-2 font-[family-name:var(--font-heading)] text-title font-extrabold">
              <Mountain className="size-5 text-primary" aria-hidden="true" />
              <span>{site.name}</span>
            </div>
            <p className="mt-3 max-w-xs text-meta text-muted-foreground">
              {site.tagline}. Dikelola langsung oleh {site.ownerName} bersama
              tim driver lokal Cikajang.
            </p>
          </div>

          <div className="text-meta">
            <h2 className="text-body font-bold">Kontak</h2>
            <p className="mt-3 flex items-start gap-2 text-muted-foreground">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{site.basecamp.address}</span>
            </p>
            <p className="text-muted-foreground">
              <a
                href={`https://wa.me/${site.whatsapp.replace("+", "")}`}
                className={`${KELAS_TAUTAN} underline underline-offset-4`}
              >
                <Phone className="size-4 shrink-0" aria-hidden="true" />
                {site.whatsappDisplay}
              </a>
            </p>
            <p className="flex items-center gap-2 text-muted-foreground">
              <Clock className="size-4 shrink-0" aria-hidden="true" />
              <span>{site.operationalHours}</span>
            </p>
          </div>

          <div className="text-meta">
            <h2 className="text-body font-bold">Halaman</h2>
            <ul className="mt-1 text-muted-foreground">
              <li>
                <Link href="/#paket" className={KELAS_TAUTAN}>
                  Pilihan paket
                </Link>
              </li>
              <li>
                <Link href="/#titik-kumpul" className={KELAS_TAUTAN}>
                  Titik kumpul
                </Link>
              </li>
              <li>
                <Link href="/#tanya-jawab" className={KELAS_TAUTAN}>
                  Tanya jawab
                </Link>
              </li>
              <li>
                <Link href="/kebijakan-pembatalan" className={KELAS_TAUTAN}>
                  Kebijakan pembatalan
                </Link>
              </li>
              <li>
                <Link href="/syarat-ketentuan" className={KELAS_TAUTAN}>
                  Syarat &amp; ketentuan
                </Link>
              </li>
              <li>
                <Link href="/admin/login" className={KELAS_TAUTAN}>
                  Masuk pengelola
                </Link>
              </li>
            </ul>
          </div>

          <div className="text-meta">
            <h2 className="text-body font-bold">Ikuti kami</h2>
            {sosial.length > 0 ? (
              <ul className="mt-1 text-muted-foreground">
                {sosial.map(({ url, profil }) => (
                  <li key={url}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={KELAS_TAUTAN}
                    >
                      <profil.Icon
                        className="size-4 shrink-0"
                        aria-hidden="true"
                      />
                      {profil.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              /* Belum ada profil yang diisi di /seo. Kolomnya tetap dirender
                 supaya grid tidak berubah bentuk saat tautannya nanti diisi. */
              <p className="mt-3 text-muted-foreground">
                Cerita dan foto trip terbaru dibagikan lewat WhatsApp kami.
              </p>
            )}
          </div>
        </div>

        <p className="mt-10 border-t border-border pt-6 text-legal text-muted-foreground">
          &copy; {new Date().getFullYear()} {site.name}. Kabupaten Garut, Jawa
          Barat.
        </p>
      </Container>
    </footer>
  );
}
