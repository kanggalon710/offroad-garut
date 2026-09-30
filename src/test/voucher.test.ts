import { describe, expect, it } from "vitest";

import { masihDalamBatasUbah } from "@/lib/kebijakan";
import {
  alasanVoucherDitolak,
  hitungDiskon,
  seragamkanKode,
  type VoucherUntukHitung,
} from "@/lib/voucher";
import { appRouter } from "@/server/routers/_app";
import { createCallerFactory } from "@/server/trpc";

const createCaller = createCallerFactory(appRouter);
const caller = createCaller({
  db: null,
  headers: new Headers(),
  user: null,
} as never);

const voucherDasar: VoucherUntukHitung = {
  discountType: "persen",
  discountValue: 10,
  maxDiscountIdr: null,
  minPax: null,
  minTotalIdr: null,
  quota: null,
  usedCount: 0,
  validFrom: null,
  validUntil: null,
  isActive: true,
};

describe("seragamkanKode", () => {
  it("membuang spasi tepi dan menjadikan huruf besar", () => {
    expect(seragamkanKode(" promoLiburan ")).toBe("PROMOLIBURAN");
  });
});

describe("hitungDiskon", () => {
  it("menghitung diskon persen dari subtotal", () => {
    expect(hitungDiskon(voucherDasar, 900_000)).toBe(90_000);
  });

  it("membatasi diskon persen pada maxDiscountIdr", () => {
    expect(
      hitungDiskon({ ...voucherDasar, maxDiscountIdr: 50_000 }, 900_000),
    ).toBe(50_000);
  });

  it("memakai nilai rupiah langsung untuk tipe nominal", () => {
    expect(
      hitungDiskon(
        { ...voucherDasar, discountType: "nominal", discountValue: 25_000 },
        900_000,
      ),
    ).toBe(25_000);
  });

  it("tidak pernah membuat total di bawah Rp1.000 (Midtrans menolak tagihan nol)", () => {
    expect(
      hitungDiskon(
        { ...voucherDasar, discountType: "nominal", discountValue: 500_000 },
        450_000,
      ),
    ).toBe(449_000);
  });
});

describe("alasanVoucherDitolak", () => {
  const today = "2026-10-01";

  it("meloloskan voucher aktif tanpa syarat", () => {
    expect(alasanVoucherDitolak(voucherDasar, 900_000, 4, today)).toBeNull();
  });

  it("menolak voucher non-aktif", () => {
    expect(
      alasanVoucherDitolak({ ...voucherDasar, isActive: false }, 900_000, 4, today),
    ).toMatch(/tidak berlaku/);
  });

  it("menolak sebelum validFrom dan setelah validUntil", () => {
    expect(
      alasanVoucherDitolak(
        { ...voucherDasar, validFrom: "2026-10-02" },
        900_000,
        4,
        today,
      ),
    ).toMatch(/belum mulai/);
    expect(
      alasanVoucherDitolak(
        { ...voucherDasar, validUntil: "2026-09-30" },
        900_000,
        4,
        today,
      ),
    ).toMatch(/kedaluwarsa/);
  });

  it("menolak saat kuota habis", () => {
    expect(
      alasanVoucherDitolak(
        { ...voucherDasar, quota: 5, usedCount: 5 },
        900_000,
        4,
        today,
      ),
    ).toMatch(/[Kk]uota/);
  });

  it("menolak di bawah minimal pax dan minimal total", () => {
    expect(
      alasanVoucherDitolak({ ...voucherDasar, minPax: 5 }, 900_000, 4, today),
    ).toMatch(/minimal 5 orang/);
    expect(
      alasanVoucherDitolak(
        { ...voucherDasar, minTotalIdr: 1_000_000 },
        900_000,
        4,
        today,
      ),
    ).toMatch(/syarat minimal/);
  });
});

describe("masihDalamBatasUbah", () => {
  it("mengizinkan perubahan jauh sebelum keberangkatan", () => {
    const besokLusa = new Date(Date.now() + 3 * 24 * 3_600_000);
    const tanggal = besokLusa.toISOString().slice(0, 10);
    expect(masihDalamBatasUbah(tanggal, "07:00:00")).toBe(true);
  });

  it("menolak perubahan yang sudah lewat batas jam kebijakan", () => {
    const kemarin = new Date(Date.now() - 24 * 3_600_000);
    const tanggal = kemarin.toISOString().slice(0, 10);
    expect(masihDalamBatasUbah(tanggal, "07:00:00")).toBe(false);
  });
});

describe("prosedur baru terdaftar di router", () => {
  it("voucher: CRUD admin dan validasi publik", () => {
    expect(typeof caller.admin.getVouchers).toBe("function");
    expect(typeof caller.admin.createVoucher).toBe("function");
    expect(typeof caller.admin.updateVoucher).toBe("function");
    expect(typeof caller.admin.deleteVoucher).toBe("function");
    expect(typeof caller.booking.validasiVoucher).toBe("function");
  });

  it("ulasan: tulis, moderasi, dan tampil publik", () => {
    expect(typeof caller.review.byPaket).toBe("function");
    expect(typeof caller.review.ringkasanSemuaPaket).toBe("function");
    expect(typeof caller.review.milikSaya).toBe("function");
    expect(typeof caller.review.simpan).toBe("function");
    expect(typeof caller.review.daftarAdmin).toBe("function");
    expect(typeof caller.review.moderasi).toBe("function");
  });

  it("pesanan: batalkan dan jadwal ulang mandiri", () => {
    expect(typeof caller.booking.batalkanPesananSaya).toBe("function");
    expect(typeof caller.booking.jadwalUlangPesananSaya).toBe("function");
  });
});
