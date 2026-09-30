/**
 * Pelacakan peristiwa corong pemesanan ke GA4.
 *
 * Nama peristiwa memakai kosakata standar e-commerce GA4 (view_item,
 * begin_checkout, purchase) supaya laporan bawaan GA4 langsung terisi
 * tanpa konfigurasi tambahan. Aman dipanggil di mana saja: kalau gtag
 * belum dimuat (ID tidak diset, pemblokir iklan), panggilan ini diam.
 */

export type EventAnalitik =
  /** Melihat halaman detail paket. */
  | "view_item"
  /** Menekan tombol bayar di form booking. */
  | "begin_checkout"
  /** Popup pembayaran Midtrans terbuka. */
  | "add_payment_info"
  /** Pembayaran dilaporkan sukses oleh Snap. */
  | "purchase"
  /** Popup pembayaran ditutup tanpa membayar. */
  | "pembayaran_batal";

type ParamAnalitik = Record<string, string | number | undefined>;

export function lacak(nama: EventAnalitik, params?: ParamAnalitik) {
  if (typeof window === "undefined") return;
  const w = window as typeof window & {
    gtag?: (...args: unknown[]) => void;
  };
  w.gtag?.("event", nama, params ?? {});
}
