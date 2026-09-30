"use client";

import { useEffect } from "react";

import { lacak } from "@/lib/analytics";

/**
 * Menembakkan view_item sekali saat halaman detail paket dibuka. Komponen
 * client terkecil yang mungkin: halamannya sendiri tetap server component.
 */
export function LacakLihatPaket({
  nama,
  harga,
}: {
  nama: string;
  harga: number;
}) {
  useEffect(() => {
    lacak("view_item", {
      currency: "IDR",
      value: harga,
      item_name: nama,
    });
  }, [nama, harga]);

  return null;
}
