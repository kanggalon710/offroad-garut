import { MessageCircle } from "lucide-react";
import type { Metadata } from "next";

import { Container } from "@/components/shared/container";
import { KebijakanSeksi } from "@/components/shared/kebijakan-seksi";
import { Button } from "@/components/ui/button";
import { kebijakanPembatalan, PEMBATALAN_RINGKAS } from "@/lib/kebijakan";
import { canonical } from "@/lib/seo";
import { site } from "@/lib/site";
import { waMeLink } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Kebijakan Pembatalan",
  description:
    "Aturan pembatalan dan pemindahan jadwal trip offroad Garut: gratis pembatalan hingga 24 jam sebelum keberangkatan, refund penuh bila trip dibatalkan karena cuaca.",
  alternates: canonical("/kebijakan-pembatalan"),
};

export default function KebijakanPembatalanPage() {
  return (
    <Container className="py-12">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-section sm:text-[2rem]">Kebijakan pembatalan</h1>
        <p className="mt-3 text-muted-foreground">
          {PEMBATALAN_RINGKAS}. Rencana bisa berubah, kami paham; aturan di
          bawah ini dibuat supaya kamu tahu persis apa yang terjadi kalau itu
          kejadian.
        </p>

        <KebijakanSeksi seksi={kebijakanPembatalan} />

        <div className="mt-10 rounded-[var(--radius-card)] bg-muted p-5">
          <p className="font-semibold">Mau membatalkan atau pindah jadwal?</p>
          <p className="mt-1 text-meta text-muted-foreground">
            Chat kami dengan menyebut kode booking di tiketmu, kami balas di
            jam operasional ({site.operationalHours}).
          </p>
          <Button variant="outline" asChild className="mt-4">
            <a
              href={waMeLink(
                site.whatsapp,
                "Halo, saya mau mengubah pesanan dengan kode booking: ",
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              Hubungi lewat WhatsApp
            </a>
          </Button>
        </div>
      </div>
    </Container>
  );
}
