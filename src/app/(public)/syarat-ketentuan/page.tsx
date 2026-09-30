import type { Metadata } from "next";
import Link from "next/link";

import { Container } from "@/components/shared/container";
import { KebijakanSeksi } from "@/components/shared/kebijakan-seksi";
import { syaratKetentuan } from "@/lib/kebijakan";
import { canonical } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Syarat & Ketentuan",
  description:
    "Syarat dan ketentuan pemesanan trip offroad Garut: aturan pemesanan, pembayaran, keberangkatan, keselamatan peserta, dan perlindungan data pemesan.",
  alternates: canonical("/syarat-ketentuan"),
};

export default function SyaratKetentuanPage() {
  return (
    <Container className="py-12">
      <div className="mx-auto max-w-2xl">
        <h1 className="text-section sm:text-[2rem]">Syarat &amp; ketentuan</h1>
        <p className="mt-3 text-muted-foreground">
          Dengan membuat pemesanan di situs ini kamu menyetujui ketentuan di
          bawah. Aturan pembatalan dan pemindahan jadwal ada di halamannya
          sendiri:{" "}
          <Link
            href="/kebijakan-pembatalan"
            className="font-semibold text-primary underline underline-offset-4"
          >
            kebijakan pembatalan
          </Link>
          .
        </p>

        <KebijakanSeksi seksi={syaratKetentuan} />
      </div>
    </Container>
  );
}
