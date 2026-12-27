import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";

import { env } from "@/env";
import { hitungKuantitas } from "@/lib/add-on";
import { isStaff } from "@/lib/roles";
import {
  isRowActive,
  paketBisaDipesan,
  paketTampil,
} from "@/lib/db/active-row";
import {
  EMAIL_AKUN_DUMMY,
  MIN_PAX,
  SLUG_PAKET_DUMMY,
  TIME_SLOT_VALUES,
} from "@/lib/constants";
import { batalkanPesanan, pakaiLagiVoucher } from "@/lib/db/status-pesanan";
import { BATAS_JAM_PEMBATALAN, masihDalamBatasUbah } from "@/lib/kebijakan";
import { sendOrderChangeAlertToOwner } from "@/lib/whatsapp";
import {
  addOnServices,
  bookingAddOns,
  bookingAllocations,
  bookings,
  jeepGalleries,
  jeeps,
  meetingPoints,
  packageGalleries,
  packages,
  payments,
  users,
  vouchers,
} from "@/lib/db/schema";
import {
  alasanVoucherDitolak,
  hitungDiskon,
  seragamkanKode,
} from "@/lib/voucher";
import { createSnapTransaction, getTransactionStatus, mapTransactionStatus } from "@/lib/midtrans";
import { generateBookingCode, normalizePhone } from "@/lib/utils";
import { protectedProcedure, publicProcedure, router } from "../trpc";

export const bookingRouter = router({
  /** Katalog paket untuk landing page. Publik, tanpa login. */
  getPackages: publicProcedure
    .input(z.object({ limit: z.number().min(1).max(50).default(10) }).optional())
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db
        .select()
        .from(packages)
        .where(paketTampil(packages))
        .orderBy(asc(packages.pricePerPaxIdr))
        .limit(input?.limit ?? 10);

      if (rows.length === 0) return [];

      const galleries = await ctx.db
        .select()
        .from(packageGalleries)
        .orderBy(asc(packageGalleries.sortOrder));

      return rows.map((pkg) => ({
        ...pkg,
        images: galleries.filter((image) => image.packageId === pkg.id),
      }));
    }),

  /**
   * Menerima slug maupun UUID. PRD §3 menuliskan rute /paket/[id]
   * sedangkan §4 menyediakan kolom slug unik untuk SEO, jadi keduanya
   * dilayani lewat satu pintu.
   */
  getPackageBySlug: publicProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.slug,
        );

      const [pkg] = await ctx.db
        .select()
        .from(packages)
        .where(
          and(
            isUuid ? eq(packages.id, input.slug) : eq(packages.slug, input.slug),
            paketTampil(packages),
          ),
        )
        .limit(1);

      if (!pkg) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Paket tidak ditemukan",
        });
      }

      const images = await ctx.db
        .select()
        .from(packageGalleries)
        .where(eq(packageGalleries.packageId, pkg.id))
        .orderBy(asc(packageGalleries.sortOrder));

      return { ...pkg, images };
    }),

  getPackageById: publicProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const [pkg] = await ctx.db
        .select()
        .from(packages)
        .where(and(eq(packages.id, input.id), paketTampil(packages)))
        .limit(1);

      if (!pkg) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Paket tidak ditemukan",
        });
      }
      return pkg;
    }),

  getMeetingPoints: publicProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(meetingPoints)
      .where(isRowActive(meetingPoints))
      .orderBy(asc(meetingPoints.name));
  }),

  /**
   * Armada yang boleh dipamerkan di halaman publik.
   *
   * Hanya unit yang ditandai `tampilPublik` oleh pengelola DAN berstatus
   * aktif. Unit yang sedang diperbaiki tidak ikut, karena memamerkan unit
   * yang tidak bisa dipakai cuma memancing pertanyaan yang tidak perlu.
   */
  getArmadaPublik: publicProcedure.query(async ({ ctx }) => {
    const armada = await ctx.db
      .select({
        id: jeeps.id,
        name: jeeps.name,
        plateNumber: jeeps.plateNumber,
        capacity: jeeps.capacity,
      })
      .from(jeeps)
      .where(
        and(
          eq(jeeps.tampilPublik, true),
          eq(jeeps.status, "active"),
          isNull(jeeps.deletedAt),
        ),
      )
      .orderBy(asc(jeeps.plateNumber));

    if (armada.length === 0) return [];

    const foto = await ctx.db
      .select()
      .from(jeepGalleries)
      .where(
        inArray(
          jeepGalleries.jeepId,
          armada.map((unit) => unit.id),
        ),
      )
      .orderBy(asc(jeepGalleries.sortOrder), asc(jeepGalleries.createdAt));

    const perUnit = new Map<string, typeof foto>();
    for (const gambar of foto) {
      const daftar = perUnit.get(gambar.jeepId) ?? [];
      daftar.push(gambar);
      perUnit.set(gambar.jeepId, daftar);
    }

    // Unit tanpa foto tidak ikut: seksi armada gunanya memperlihatkan
    // kondisi Jeep, dan kartu berisi gambar cadangan tidak membuktikan apa pun.
    return armada
      .map((unit) => ({ ...unit, images: perUnit.get(unit.id) ?? [] }))
      .filter((unit) => unit.images.length > 0);
  }),

  /** Layanan tambahan aktif yang bisa dipilih saat memesan. Publik. */
  getAddOnServices: publicProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(addOnServices)
      .where(isRowActive(addOnServices))
      .orderBy(asc(addOnServices.priceIdr));
  }),

  /**
   * Mengecek ketersediaan paket dalam rentang hari ke depan.
   * Mengembalikan peta { "YYYY-MM-DD": isAvailable }.
   * isAvailable = false artinya seluruh slot jeep pada tanggal itu sudah penuh.
   */
  getAvailability: publicProcedure
    .input(
      z.object({
        packageId: z.string().uuid(),
        daysAhead: z.number().int().min(1).max(60).default(14),
      }),
    )
    .query(async ({ ctx, input }) => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // 1. Pastikan paket ada
      const [pkg] = await ctx.db
        .select()
        .from(packages)
        .where(and(eq(packages.id, input.packageId), isNull(packages.deletedAt)))
        .limit(1);

      if (!pkg) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Paket tidak ditemukan" });
      }

      // 2. Hitung total kapasitas per keberangkatan (semua jeep aktif).
      // Armada yang sama melayani pagi dan siang, jadi kapasitasnya
      // berlaku per slot, bukan per hari.
      const jeepRows = await ctx.db
        .select({ capacity: jeeps.capacity })
        .from(jeeps)
        .where(and(eq(jeeps.status, "active"), isNull(jeeps.deletedAt)));

      const kapasitasPerSlot = jeepRows.reduce((sum, r) => sum + r.capacity, 0);

      // 3. Ambil okupansi per tanggal per slot dalam rentang tanggal.
      // SEMUA paket dihitung, bukan hanya paket yang sedang dilihat:
      // armadanya satu dan dipakai bergantian oleh semua paket, jadi
      // pesanan paket lain di jam yang sama ikut memakan kursi.
      const formatIso = (d: Date): string => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const day = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
      };
      const todayStr = formatIso(today);
      const endDate = new Date(today);
      endDate.setDate(endDate.getDate() + input.daysAhead);
      const endStr = formatIso(endDate);

      const occupiedRows =
        kapasitasPerSlot > 0
          ? await ctx.db
              .select({
                date: bookings.bookingDate,
                slot: bookings.timeSlot,
                totalPax: sql<number>`COALESCE(SUM(${bookings.paxCount}), 0)`,
              })
              .from(bookings)
              .where(
                and(
                  gte(bookings.bookingDate, todayStr),
                  lte(bookings.bookingDate, endStr),
                  // "paid" ikut dihitung: pesanan lunas yang belum
                  // dialokasikan jeep tetap akan membutuhkan kursi.
                  inArray(bookings.status, ["paid", "confirmed", "completed"]),
                  isNull(bookings.deletedAt),
                ),
              )
              .groupBy(bookings.bookingDate, bookings.timeSlot)
          : [];

      const occupiedMap = new Map<string, number>();
      for (const row of occupiedRows) {
        const dateKey = typeof row.date === "string"
          ? row.date
          : (row.date as unknown as Date).toISOString().slice(0, 10);
        occupiedMap.set(`${dateKey}|${row.slot}`, Number(row.totalPax));
      }

      // 4. Sisa kursi per tanggal per slot untuk N hari ke depan.
      const result: Record<string, Record<string, number>> = {};
      for (let i = 0; i < input.daysAhead; i += 1) {
        const d = new Date(today);
        d.setDate(d.getDate() + i);
        const key = formatIso(d);
        const slots: Record<string, number> = {};
        for (const slot of TIME_SLOT_VALUES) {
          const occupied = occupiedMap.get(`${key}|${slot}`) ?? 0;
          slots[slot] = Math.max(0, kapasitasPerSlot - occupied);
        }
        result[key] = slots;
      }

      return result;
    }),

  /**
   * AC-BOOKING-1/2/3. Menyimpan pesanan lalu langsung menukarnya
   * dengan token Snap. Keduanya berada dalam satu transaksi supaya
   * kegagalan di tengah tidak meninggalkan pesanan gantung tanpa
   * jalur pembayaran (AC-PERFORMA-3).
   */
  /**
   * Pratinjau diskon untuk form booking. Subtotal di sini berasal dari
   * kalkulator klien dan HANYA menentukan angka pratinjau; saat pesanan
   * benar-benar dibuat, createBooking menghitung ulang subtotal dan
   * diskon dari database, jadi memalsukan pratinjau tidak menghasilkan
   * apa-apa.
   */
  validasiVoucher: protectedProcedure
    .input(
      z.object({
        code: z.string().trim().min(2).max(40),
        subtotalIdr: z.number().int().min(0),
        paxCount: z.number().int().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      const kode = seragamkanKode(input.code);
      const [voucher] = await ctx.db
        .select()
        .from(vouchers)
        .where(and(eq(vouchers.code, kode), isNull(vouchers.deletedAt)))
        .limit(1);

      if (!voucher) {
        return { valid: false as const, pesan: "Kode promo tidak ditemukan." };
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const alasan = alasanVoucherDitolak(
        voucher,
        input.subtotalIdr,
        input.paxCount,
        todayStr,
      );
      if (alasan) return { valid: false as const, pesan: alasan };

      return {
        valid: true as const,
        code: voucher.code,
        description: voucher.description,
        diskonIdr: hitungDiskon(voucher, input.subtotalIdr),
      };
    }),

  createBooking: protectedProcedure
    .input(
      z.object({
        packageId: z.string().uuid(),
        meetingPointId: z.string().uuid(),
        bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal salah"),
        timeSlot: z.string().refine((value) => TIME_SLOT_VALUES.includes(value), {
          message: "Jam keberangkatan tidak tersedia",
        }),
        paxCount: z.number().int().min(MIN_PAX, `Minimal pemesanan ${MIN_PAX} pax`),
        contactName: z.string().min(2, "Nama minimal 2 huruf").max(255),
        contactPhone: z.string().min(8, "Nomor WhatsApp belum lengkap"),
        specialRequests: z.string().max(500).optional(),
        /**
         * Hanya id-nya. Jumlahnya SENGAJA tidak diterima dari peramban:
         * ia diturunkan di server dari pricing_unit dan paxCount, jadi
         * memalsukannya mustahil, bukan sekadar tervalidasi.
         */
        addOns: z.array(z.string().uuid()).max(20).optional(),
        /**
         * Hanya kodenya. Besar diskon SELALU dihitung ulang di sini dari
         * baris voucher di database, bukan dari pratinjau di peramban.
         */
        voucherCode: z.string().trim().min(2).max(40).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const phone = normalizePhone(input.contactPhone);
      if (!phone) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Nomor WhatsApp tidak valid. Contoh: 0812 3456 7890",
        });
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (new Date(`${input.bookingDate}T00:00:00`) < today) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Tanggal keberangkatan sudah lewat",
        });
      }

      const [pkg] = await ctx.db
        .select()
        .from(packages)
        .where(and(eq(packages.id, input.packageId), paketBisaDipesan(packages)))
        .limit(1);

      if (!pkg) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Paket tidak ditemukan atau sedang tidak dijual",
        });
      }

      if (input.paxCount < pkg.minPax) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Minimal pemesanan ${pkg.minPax} pax`,
        });
      }

      if (input.paxCount > pkg.maxPax) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Maksimal ${pkg.maxPax} pax untuk paket ini. Hubungi kami lewat WhatsApp untuk rombongan lebih besar.`,
        });
      }

      // Paket dummy khusus akun testing: hindari pengguna nyata memesan
      // paket dengan harga percobaan.
      if (
        pkg.slug === SLUG_PAKET_DUMMY &&
        ctx.user.email !== EMAIL_AKUN_DUMMY
      ) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Paket ini khusus akun testing dan tidak bisa dipesan.",
        });
      }

      const totalIdr = pkg.pricePerPaxIdr * input.paxCount;
      const bookingCode = generateBookingCode();

      // Ambil detail add-on services yang dipilih untuk validasi dan
      // perhitungan harga. Tidak percaya harga dari client.
      const idAddOnDiminta = [...new Set(input.addOns ?? [])];
      const selectedAddOns =
        idAddOnDiminta.length > 0
          ? await ctx.db
              .select()
              .from(addOnServices)
              .where(
                and(
                  inArray(addOnServices.id, idAddOnDiminta),
                  isRowActive(addOnServices),
                ),
              )
          : [];

      const addOnMap = new Map(selectedAddOns.map((a) => [a.id, a]));
      const addOnItems: {
        id: string;
        name: string;
        price: number;
        quantity: number;
      }[] = [];
      let addOnTotal = 0;

      for (const addOnId of idAddOnDiminta) {
        const svc = addOnMap.get(addOnId);
        if (!svc) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Layanan tambahan tidak ditemukan atau sudah dinonaktifkan.",
          });
        }
        // Helper yang sama dipakai kartu rincian biaya di peramban, jadi
        // angka yang dilihat tamu tidak mungkin berbeda dari yang ditagih.
        const quantity = hitungKuantitas(svc.pricingUnit, input.paxCount);
        addOnItems.push({
          id: svc.id,
          name: svc.name,
          price: svc.priceIdr,
          quantity,
        });
        addOnTotal += svc.priceIdr * quantity;
      }

      const grandTotalIdr = totalIdr + addOnTotal;

      // Voucher divalidasi terhadap subtotal yang BARU dihitung server di
      // atas. Kuota baru diklaim di dalam transaksi supaya dua pemesan
      // serentak tidak bisa memakai slot terakhir yang sama.
      let voucherDipakai: { id: string; code: string; diskonIdr: number } | null =
        null;
      if (input.voucherCode) {
        const kode = seragamkanKode(input.voucherCode);
        const [voucher] = await ctx.db
          .select()
          .from(vouchers)
          .where(and(eq(vouchers.code, kode), isNull(vouchers.deletedAt)))
          .limit(1);

        const todayStr = new Date().toISOString().slice(0, 10);
        const alasan = voucher
          ? alasanVoucherDitolak(voucher, grandTotalIdr, input.paxCount, todayStr)
          : "Kode promo tidak ditemukan.";
        if (!voucher || alasan) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: alasan ?? "Kode promo tidak ditemukan.",
          });
        }

        voucherDipakai = {
          id: voucher.id,
          code: voucher.code,
          diskonIdr: hitungDiskon(voucher, grandTotalIdr),
        };
      }

      const diskonIdr = voucherDipakai?.diskonIdr ?? 0;
      const totalDitagih = grandTotalIdr - diskonIdr;

      const hasil = await ctx.db.transaction(async (tx) => {
        const bookingId = randomUUID();

        if (voucherDipakai) {
          // UPDATE berkondisi: kalau kuota sudah habis karena pesanan lain
          // yang menyalip, tidak ada baris yang berubah dan pesanan batal.
          const klaim = await tx
            .update(vouchers)
            .set({
              usedCount: sql`${vouchers.usedCount} + 1`,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(vouchers.id, voucherDipakai.id),
                sql`(${vouchers.quota} IS NULL OR ${vouchers.usedCount} < ${vouchers.quota})`,
              ),
            );
          if (klaim[0].affectedRows === 0) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "Kuota kode promo ini baru saja habis.",
            });
          }
        }

        await tx
          .insert(bookings)
          .values({
            id: bookingId,
            bookingCode,
            userId: ctx.user.id,
            packageId: pkg.id,
            meetingPointId: input.meetingPointId,
            bookingDate: input.bookingDate,
            timeSlot: input.timeSlot,
            paxCount: input.paxCount,
            totalIdr: totalDitagih,
            voucherCode: voucherDipakai?.code ?? null,
            discountIdr: diskonIdr,
            status: "awaiting_payment",
            contactName: input.contactName,
            contactPhone: phone,
            specialRequests: input.specialRequests ?? null,
          });

        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);

        if (!booking) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Pesanan gagal disimpan",
          });
        }

        // Simpan add-on yang dipilih ke booking_add_ons
        if (addOnItems.length > 0) {
          await tx.insert(bookingAddOns).values(
            addOnItems.map((item) => ({
              id: randomUUID(),
              bookingId: booking.id,
              addOnId: item.id,
              quantity: item.quantity,
              // Snapshot: e-ticket lama tidak boleh ikut berubah kalau
              // pemilik menyesuaikan tarif add-on nanti.
              unitPriceIdr: item.price,
            })),
          );
        }

        // Kalau Midtrans menolak, exception di bawah membatalkan
        // seluruh transaksi: tidak ada pesanan tanpa jalur bayar.
        const snap = await createSnapTransaction({
          orderId: booking.bookingCode,
          grossAmount: totalDitagih,
          customer: {
            name: input.contactName,
            email: ctx.user.email,
            phone,
          },
          items: [
            {
              id: pkg.id,
              price: pkg.pricePerPaxIdr,
              quantity: input.paxCount,
              name: pkg.name,
            },
            ...addOnItems.map((item) => ({
              id: item.id,
              price: item.price,
              quantity: item.quantity,
              name: item.name,
            })),
            // Midtrans mewajibkan jumlah item sama dengan gross_amount,
            // jadi diskon masuk sebagai item bernilai negatif.
            ...(voucherDipakai && diskonIdr > 0
              ? [
                  {
                    id: voucherDipakai.id,
                    price: -diskonIdr,
                    quantity: 1,
                    name: `Diskon (${voucherDipakai.code})`,
                  },
                ]
              : []),
          ],
          finishUrl: `${env.NEXT_PUBLIC_APP_URL}/ticket/${booking.bookingCode}`,
        });

        // Token disimpan supaya tombol "Lanjutkan Pembayaran" di halaman
        // E-Ticket bisa memakai ulang transaksi yang sama. Membuat
        // transaksi baru akan ditolak Midtrans karena order_id kembar.
        await tx.insert(payments).values({
          id: randomUUID(),
          bookingId: booking.id,
          amountIdr: totalDitagih,
          status: "pending",
          metadata: {
            snapToken: snap.token,
            snapRedirectUrl: snap.redirectUrl,
          },
        });

        return {
          bookingCode: booking.bookingCode,
          totalIdr: totalDitagih,
          snapToken: snap.token,
          snapRedirectUrl: snap.redirectUrl,
        };
      });

      // Melengkapi profil dilakukan SETELAH transaksi dikunci, dan
      // hanya kalau nomornya belum dipakai akun lain. `users.phone`
      // bersifat unique (PRD §4), sementara satu nomor keluarga wajar
      // dipakai beberapa akun. Kalau langkah ini ikut di dalam
      // transaksi, bentrok nomor akan menggagalkan pesanan yang
      // sebenarnya sudah sah.
      if (!ctx.user.phone) {
        try {
          const [exists] = await ctx.db
            .select({ one: users.id })
            .from(users)
            .where(eq(users.phone, phone))
            .limit(1);

          if (!exists) {
            await ctx.db
              .update(users)
              .set({ phone, updatedAt: new Date() })
              .where(eq(users.id, ctx.user.id));
          }
        } catch (error) {
          const pesan = error instanceof Error ? error.message : "unknown";
          console.error(`[booking] gagal melengkapi profil: ${pesan}`);
        }
      }

      return hasil;
    }),

  /**
   * AC-PERFORMA-1: customer hanya boleh melihat pesanannya sendiri.
   * Filter user_id ikut masuk ke klausa WHERE, bukan dicek setelah
   * baris terlanjur diambil.
   */
  getBookingByCode: protectedProcedure
    .input(z.object({ bookingCode: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const pengelola = isStaff(ctx.user.role);

      const [row] = await ctx.db
        .select({
          booking: bookings,
          pkg: packages,
          meetingPoint: meetingPoints,
          payment: payments,
        })
        .from(bookings)
        .innerJoin(packages, eq(packages.id, bookings.packageId))
        .leftJoin(
          meetingPoints,
          eq(meetingPoints.id, bookings.meetingPointId),
        )
        .leftJoin(payments, eq(payments.bookingId, bookings.id))
        .where(
          pengelola
            ? eq(bookings.bookingCode, input.bookingCode)
            : and(
                eq(bookings.bookingCode, input.bookingCode),
                eq(bookings.userId, ctx.user.id),
              ),
        )
        .limit(1);

      if (!row) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Pesanan tidak ditemukan",
        });
      }

      // Satu query tambahan, bukan satu query per baris add-on. Harga dan
      // jumlahnya dibaca dari snapshot di booking_add_ons, bukan dari tarif
      // add-on yang berlaku sekarang, supaya e-ticket lama tetap cocok
      // dengan yang sudah ditagih Midtrans.
      const addOns = await ctx.db
        .select({
          id: bookingAddOns.id,
          name: addOnServices.name,
          pricingUnit: addOnServices.pricingUnit,
          quantity: bookingAddOns.quantity,
          unitPriceIdr: bookingAddOns.unitPriceIdr,
        })
        .from(bookingAddOns)
        .innerJoin(
          addOnServices,
          eq(addOnServices.id, bookingAddOns.addOnId),
        )
        .where(eq(bookingAddOns.bookingId, row.booking.id))
        .orderBy(asc(addOnServices.name));

      return { ...row, addOns };
    }),

  /**
   * Mengecek status transaksi Midtrans saat ini dan memperbarui
   * status lokal bila perlu. Dipakai halaman E-Ticket untuk
   * menyegarkan status saat webhook Midtrans belum sampai (misalnya
   * transaksi sudah expire tapi tab dibuka sebelum notifikasi diterima).
   */
  syncBookingStatus: protectedProcedure
    .input(z.object({ bookingCode: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const pengelola = isStaff(ctx.user.role);

      const [booking] = await ctx.db
        .select()
        .from(bookings)
        .where(
          pengelola
            ? eq(bookings.bookingCode, input.bookingCode)
            : and(
                eq(bookings.bookingCode, input.bookingCode),
                eq(bookings.userId, ctx.user.id),
              ),
        )
        .limit(1);

      if (!booking) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Pesanan tidak ditemukan" });
      }

      // Hanya perlu sinkronisasi kalau pembayaran belum berhasil.
      if (
        booking.status === "paid" ||
        booking.status === "confirmed" ||
        booking.status === "completed"
      ) {
        return { status: booking.status, synced: false };
      }

      try {
        const notification = await getTransactionStatus(booking.bookingCode);
        if (!notification) return { status: booking.status, synced: false };

        const newStatus = mapTransactionStatus(notification);
        if (newStatus === "paid" || newStatus === "failed") {
          return await ctx.db.transaction(async (tx) => {
            // Webhook bisa datang selama menunggu jawaban Midtrans, jadi
            // status dibaca ulang dengan baris terkunci.
            const [kini] = await tx
              .select()
              .from(bookings)
              .where(eq(bookings.id, booking.id))
              .for("update")
              .limit(1);
            if (
              !kini ||
              kini.status === "paid" ||
              kini.status === "confirmed" ||
              kini.status === "completed"
            ) {
              return { status: kini?.status ?? booking.status, synced: false };
            }

            if (newStatus === "paid") {
              await tx
                .update(bookings)
                .set({ status: "paid", updatedAt: new Date() })
                .where(eq(bookings.id, kini.id));
              await pakaiLagiVoucher(tx, kini);
              return { status: "paid" as const, synced: true };
            }

            const berubah = await batalkanPesanan(tx, kini);
            return { status: "cancelled" as const, synced: berubah };
          });
        }
      } catch (error) {
        const pesan = error instanceof Error ? error.message : "unknown";
        console.warn(`[booking] sinkronisasi Midtrans gagal: ${pesan}`);
      }

      return { status: booking.status, synced: false };
    }),

  /** Riwayat pesanan milik user yang sedang login. */
  myBookings: protectedProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select({ booking: bookings, pkg: packages })
      .from(bookings)
      .innerJoin(packages, eq(packages.id, bookings.packageId))
      .where(eq(bookings.userId, ctx.user.id))
      .orderBy(desc(bookings.createdAt))
      .limit(20);
  }),

  /**
   * Pembatalan mandiri oleh tamu, mengikuti kebijakan pembatalan yang
   * tayang di /kebijakan-pembatalan: pesanan yang belum dibayar bisa
   * dibatalkan kapan saja, yang sudah dibayar hanya sampai batas jam
   * kebijakan sebelum keberangkatan. Refund tetap diproses manual oleh
   * pengelola lewat WhatsApp; status refund TIDAK diubah di sini.
   */
  batalkanPesananSaya: protectedProcedure
    .input(z.object({ bookingId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [baris] = await ctx.db
        .select({ booking: bookings, pkg: packages })
        .from(bookings)
        .innerJoin(packages, eq(packages.id, bookings.packageId))
        .where(
          and(
            eq(bookings.id, input.bookingId),
            eq(bookings.userId, ctx.user.id),
            isNull(bookings.deletedAt),
          ),
        )
        .limit(1);

      if (!baris) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Pesanan tidak ditemukan" });
      }
      const { booking, pkg } = baris;

      if (booking.status === "cancelled" || booking.status === "completed") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pesanan ini sudah selesai atau sudah dibatalkan.",
        });
      }

      const sudahBayar = booking.status === "paid" || booking.status === "confirmed";
      if (sudahBayar && !masihDalamBatasUbah(booking.bookingDate, booking.timeSlot)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Pembatalan mandiri hanya bisa sampai ${BATAS_JAM_PEMBATALAN} jam sebelum keberangkatan. Hubungi kami lewat WhatsApp untuk dibantu.`,
        });
      }

      await ctx.db.transaction(async (tx) => {
        await batalkanPesanan(tx, booking);
        // Jeep yang tadinya dialokasikan langsung bebas dipakai pesanan lain.
        await tx
          .delete(bookingAllocations)
          .where(eq(bookingAllocations.bookingId, booking.id));
      });

      // Notifikasi gagal tidak menggagalkan pembatalan yang sudah tercatat.
      const notif = await sendOrderChangeAlertToOwner({
        judul: "Pesanan Dibatalkan Tamu",
        bookingCode: booking.bookingCode,
        packageName: pkg.name,
        contactName: booking.contactName,
        contactPhone: booking.contactPhone,
        detail: [
          `Tanggal jalan: ${booking.bookingDate} ${booking.timeSlot}`,
          sudahBayar
            ? `Sudah dibayar ${booking.totalIdr.toLocaleString("id-ID")} - perlu proses refund manual.`
            : "Belum dibayar, tidak ada refund.",
        ],
      });
      if (!notif.ok) {
        console.error(`[booking] notif pembatalan gagal: ${notif.reason}`);
      }

      return { ok: true as const, perluRefund: sudahBayar };
    }),

  /**
   * Pindah jadwal mandiri, satu kali jalan tetap lewat aturan yang sama
   * dengan pembatalan. Tanggal baru dicek ketersediaannya terhadap
   * SELURUH armada aktif di slot itu sebelum dipindah.
   */
  jadwalUlangPesananSaya: protectedProcedure
    .input(
      z.object({
        bookingId: z.string().uuid(),
        bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal salah"),
        timeSlot: z.string().refine((value) => TIME_SLOT_VALUES.includes(value), {
          message: "Jam keberangkatan tidak tersedia",
        }),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [baris] = await ctx.db
        .select({ booking: bookings, pkg: packages })
        .from(bookings)
        .innerJoin(packages, eq(packages.id, bookings.packageId))
        .where(
          and(
            eq(bookings.id, input.bookingId),
            eq(bookings.userId, ctx.user.id),
            isNull(bookings.deletedAt),
          ),
        )
        .limit(1);

      if (!baris) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Pesanan tidak ditemukan" });
      }
      const { booking, pkg } = baris;

      if (booking.status === "cancelled" || booking.status === "completed") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Pesanan ini sudah selesai atau sudah dibatalkan.",
        });
      }

      const sudahBayar = booking.status === "paid" || booking.status === "confirmed";
      if (sudahBayar && !masihDalamBatasUbah(booking.bookingDate, booking.timeSlot)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Pindah jadwal mandiri hanya bisa sampai ${BATAS_JAM_PEMBATALAN} jam sebelum keberangkatan. Hubungi kami lewat WhatsApp untuk dibantu.`,
        });
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (new Date(`${input.bookingDate}T00:00:00`) < today) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Tanggal pengganti sudah lewat",
        });
      }

      // Cek kapasitas tanggal+slot baru terhadap seluruh armada aktif.
      const jeepRows = await ctx.db
        .select({ capacity: jeeps.capacity })
        .from(jeeps)
        .where(and(eq(jeeps.status, "active"), isNull(jeeps.deletedAt)));
      const kapasitas = jeepRows.reduce((sum, r) => sum + r.capacity, 0);

      const [okupansi] = await ctx.db
        .select({
          totalPax: sql<number>`COALESCE(SUM(${bookings.paxCount}), 0)`,
        })
        .from(bookings)
        .where(
          and(
            eq(bookings.bookingDate, input.bookingDate),
            eq(bookings.timeSlot, input.timeSlot),
            inArray(bookings.status, ["paid", "confirmed", "completed"]),
            isNull(bookings.deletedAt),
            ne(bookings.id, booking.id),
          ),
        );

      const sisa = kapasitas - Number(okupansi?.totalPax ?? 0);
      if (sisa < booking.paxCount) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Tanggal dan jam pengganti sudah tidak cukup kursinya. Pilih tanggal lain atau hubungi kami lewat WhatsApp.",
        });
      }

      const statusBaru =
        booking.status === "confirmed" ? ("paid" as const) : booking.status;

      await ctx.db.transaction(async (tx) => {
        await tx
          .update(bookings)
          .set({
            bookingDate: input.bookingDate,
            timeSlot: input.timeSlot,
            // Alokasi Jeep milik jadwal lama dilepas, jadi status turun
            // kembali ke "paid" sampai pengelola mengalokasikan ulang.
            status: statusBaru,
            updatedAt: new Date(),
          })
          .where(eq(bookings.id, booking.id));
        await tx
          .delete(bookingAllocations)
          .where(eq(bookingAllocations.bookingId, booking.id));
      });

      const notif = await sendOrderChangeAlertToOwner({
        judul: "Jadwal Dipindah Tamu",
        bookingCode: booking.bookingCode,
        packageName: pkg.name,
        contactName: booking.contactName,
        contactPhone: booking.contactPhone,
        detail: [
          `Jadwal lama: ${booking.bookingDate} ${booking.timeSlot}`,
          `Jadwal baru: ${input.bookingDate} ${input.timeSlot}`,
          "Alokasi Jeep dilepas, perlu dialokasikan ulang.",
        ],
      });
      if (!notif.ok) {
        console.error(`[booking] notif pindah jadwal gagal: ${notif.reason}`);
      }

      return { ok: true as const };
    }),
});
