import { and, eq, isNull, ne, sql } from "drizzle-orm";

import type { Transaction } from "./audit";
import { bookings, vouchers } from "./schema";

/**
 * Satu-satunya pintu untuk membatalkan pesanan, supaya kuota voucher
 * selalu ikut kembali dari jalur mana pun (tamu, webhook, sinkronisasi).
 *
 * UPDATE-nya berkondisi: Midtrans mengulang notifikasi dan tombol batal
 * bisa tertekan dua kali, tapi hanya satu yang mengubah baris, jadi kuota
 * kembali tepat satu kali. Mengembalikan false kalau pesanan memang sudah
 * batal sebelumnya.
 */
export async function batalkanPesanan(
  tx: Transaction,
  booking: { id: string; voucherCode: string | null },
): Promise<boolean> {
  const hasil = await tx
    .update(bookings)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(and(eq(bookings.id, booking.id), ne(bookings.status, "cancelled")));
  if (hasil[0].affectedRows === 0) return false;

  if (booking.voucherCode) {
    await tx
      .update(vouchers)
      .set({
        usedCount: sql`GREATEST(${vouchers.usedCount} - 1, 0)`,
        updatedAt: new Date(),
      })
      .where(and(eq(vouchers.code, booking.voucherCode), isNull(vouchers.deletedAt)));
  }
  return true;
}

/**
 * Pembayaran yang masuk setelah pesanan batal menghidupkan pesanannya lagi
 * dengan harga diskon, jadi vouchernya terhitung dipakai lagi. Kuota tidak
 * diperiksa: uangnya sudah diterima. Panggil saat baris booking terkunci.
 */
export async function pakaiLagiVoucher(
  tx: Transaction,
  booking: { status: string; voucherCode: string | null },
): Promise<void> {
  if (booking.status !== "cancelled" || !booking.voucherCode) return;
  await tx
    .update(vouchers)
    .set({ usedCount: sql`${vouchers.usedCount} + 1`, updatedAt: new Date() })
    .where(and(eq(vouchers.code, booking.voucherCode), isNull(vouchers.deletedAt)));
}
