/**
 * Aturan voucher dalam satu modul, dipakai prosedur pratinjau
 * (validasiVoucher) dan pembuatan pesanan (createBooking), supaya kedua
 * jalur tidak pernah menghitung diskon dengan rumus yang berbeda.
 */

export type VoucherUntukHitung = {
  discountType: "persen" | "nominal";
  discountValue: number;
  maxDiscountIdr: number | null;
  minPax: number | null;
  minTotalIdr: number | null;
  quota: number | null;
  usedCount: number;
  validFrom: string | null;
  validUntil: string | null;
  isActive: boolean;
};

/** Kode diseragamkan sebelum dicocokkan: huruf besar, tanpa spasi tepi. */
export function seragamkanKode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Mengembalikan pesan penolakan, atau null kalau voucher sah untuk
 * subtotal dan jumlah orang ini. Tanggal dibandingkan sebagai string
 * "YYYY-MM-DD", konsisten dengan penyimpanan tanggal di skema.
 */
export function alasanVoucherDitolak(
  voucher: VoucherUntukHitung,
  subtotalIdr: number,
  paxCount: number,
  today: string,
): string | null {
  if (!voucher.isActive) return "Kode promo ini sudah tidak berlaku.";
  if (voucher.validFrom && today < voucher.validFrom) {
    return "Kode promo ini belum mulai berlaku.";
  }
  if (voucher.validUntil && today > voucher.validUntil) {
    return "Kode promo ini sudah kedaluwarsa.";
  }
  if (voucher.quota !== null && voucher.usedCount >= voucher.quota) {
    return "Kuota kode promo ini sudah habis.";
  }
  if (voucher.minPax !== null && paxCount < voucher.minPax) {
    return `Kode ini berlaku untuk minimal ${voucher.minPax} orang.`;
  }
  if (voucher.minTotalIdr !== null && subtotalIdr < voucher.minTotalIdr) {
    return "Total pesanan belum mencapai syarat minimal kode ini.";
  }
  return null;
}

/**
 * Besar diskon dalam rupiah. Dibatasi supaya total setelah diskon tidak
 * pernah di bawah Rp1.000: Midtrans menolak tagihan nol, dan tiket
 * gratis penuh memang bukan tujuan fitur promo.
 */
export function hitungDiskon(
  voucher: Pick<
    VoucherUntukHitung,
    "discountType" | "discountValue" | "maxDiscountIdr"
  >,
  subtotalIdr: number,
): number {
  let diskon =
    voucher.discountType === "persen"
      ? Math.floor((subtotalIdr * voucher.discountValue) / 100)
      : voucher.discountValue;

  if (voucher.maxDiscountIdr !== null) {
    diskon = Math.min(diskon, voucher.maxDiscountIdr);
  }

  return Math.max(0, Math.min(diskon, subtotalIdr - 1_000));
}
