import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  sql,
  sum,
} from "drizzle-orm";
import { z } from "zod";

import { env } from "@/env";
import { TIME_SLOT_VALUES } from "@/lib/constants";
import { HARI_PERINGATAN_SERVIS } from "@/lib/laporan";
import { catatAudit } from "@/lib/db/audit";
import {
  addOnServices,
  bookingAllocations,
  bookings,
  jeepGalleries,
  jeepMaintenances,
  jeeps,
  meetingPoints,
  packageGalleries,
  packages,
  vouchers,
} from "@/lib/db/schema";
import { seragamkanKode } from "@/lib/voucher";
import { adminProcedure, router } from "../trpc";

/** Satu sumber untuk validasi status paket di seluruh prosedur. */
const STATUS_PAKET = z.enum(["aktif", "dijeda", "tersembunyi"]);

const TANGGAL_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Satu skema untuk buat dan ubah voucher. Batasan yang saling terkait
 * (persen maksimal 100, rentang tanggal tidak terbalik) dicek di sini,
 * bukan di form, supaya tidak bisa dilewati.
 */
const SKEMA_VOUCHER = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9-]+$/, "Kode hanya huruf, angka, dan tanda hubung"),
    description: z.string().trim().max(255).optional(),
    discountType: z.enum(["persen", "nominal"]),
    discountValue: z.number().int().min(1),
    maxDiscountIdr: z.number().int().min(1000).nullish(),
    minPax: z.number().int().min(1).nullish(),
    minTotalIdr: z.number().int().min(0).nullish(),
    quota: z.number().int().min(1).nullish(),
    validFrom: z.string().regex(TANGGAL_ISO).nullish(),
    validUntil: z.string().regex(TANGGAL_ISO).nullish(),
    isActive: z.boolean(),
  })
  .refine(
    (v) => v.discountType !== "persen" || v.discountValue <= 100,
    { message: "Diskon persen maksimal 100", path: ["discountValue"] },
  )
  .refine(
    (v) => !v.validFrom || !v.validUntil || v.validFrom <= v.validUntil,
    { message: "Tanggal mulai tidak boleh setelah tanggal berakhir", path: ["validUntil"] },
  );

/** Pesanan yang sudah dibatalkan tidak lagi mengunci armada. */
const ACTIVE_BOOKING_STATUSES = [
  "paid",
  "confirmed",
  "completed",
] as const;

export const adminRouter = router({
  /** Kartu ringkasan di atas dashboard. */
  getSummary: adminProcedure.query(async ({ ctx }) => {
    const today = new Date().toISOString().slice(0, 10);

    const [paidToday] = await ctx.db
      .select({
        orders: count(),
        revenue: sum(bookings.totalIdr).mapWith(Number),
      })
      .from(bookings)
      .where(
        and(
          eq(bookings.bookingDate, today),
          inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES]),
        ),
      );

    const [needsAction] = await ctx.db
      .select({ total: count() })
      .from(bookings)
      .where(eq(bookings.status, "paid"));

    // Unit yang servis berikutnya sudah dekat atau lewat. Hanya yang punya
    // jadwal: unit tanpa servisBerikutnya memang belum dijadwalkan, dan
    // memperingatkannya cuma melatih pengelola mengabaikan peringatan.
    const batas = new Date();
    batas.setDate(batas.getDate() + HARI_PERINGATAN_SERVIS);
    const batasTanggal = batas.toISOString().slice(0, 10);

    const perluServis = await ctx.db
      .selectDistinct({ jeepId: jeepMaintenances.jeepId })
      .from(jeepMaintenances)
      .innerJoin(jeeps, eq(jeeps.id, jeepMaintenances.jeepId))
      .where(
        and(
          isNotNull(jeepMaintenances.servisBerikutnya),
          lte(jeepMaintenances.servisBerikutnya, batasTanggal),
          isNull(jeeps.deletedAt),
        ),
      );

    return {
      ordersToday: paidToday?.orders ?? 0,
      revenueToday: paidToday?.revenue ?? 0,
      needsAction: needsAction?.total ?? 0,
      perluServis: perluServis.length,
    };
  }),

  /**
   * AC-MANAJEMEN-1: pesanan lunas yang belum dapat Jeep tampil
   * paling atas, terbaru dulu.
   */
  getPendingOrders: adminProcedure
    .input(z.object({ limit: z.number().min(1).max(100).default(30) }).optional())
    .query(async ({ ctx, input }) => {
      return ctx.db
        .select({
          booking: bookings,
          packageName: packages.name,
        })
        .from(bookings)
        .innerJoin(packages, eq(packages.id, bookings.packageId))
        .where(eq(bookings.status, "paid"))
        .orderBy(desc(bookings.createdAt))
        .limit(input?.limit ?? 30);
    }),

  /** Semua pesanan aktif untuk halaman /orders. */
  getOrders: adminProcedure
    .input(
      z
        .object({
          status: z
            .enum([
              "awaiting_payment",
              "paid",
              "confirmed",
              "completed",
              "cancelled",
            ])
            .optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      const rows = await ctx.db
        .select({
          booking: bookings,
          packageName: packages.name,
        })
        .from(bookings)
        .innerJoin(packages, eq(packages.id, bookings.packageId))
        .where(
          input?.status
            ? eq(bookings.status, input.status)
            : ne(bookings.status, "cancelled"),
        )
        .orderBy(desc(bookings.bookingDate), desc(bookings.createdAt))
        .limit(100);

      if (rows.length === 0) return [];

      /**
       * Armada diambil terpisah lalu dikelompokkan, bukan lewat join.
       * Rombongan besar memakai lebih dari satu Jeep, dan join biasa
       * akan menggandakan barisnya sehingga satu pesanan tampil
       * berulang di daftar admin.
       */
      const alokasi = await ctx.db
        .select({
          bookingId: bookingAllocations.bookingId,
          jeepId: jeeps.id,
          jeepName: jeeps.name,
          jeepPlate: jeeps.plateNumber,
        })
        .from(bookingAllocations)
        .innerJoin(jeeps, eq(jeeps.id, bookingAllocations.jeepId))
        .where(
          inArray(
            bookingAllocations.bookingId,
            rows.map((row) => row.booking.id),
          ),
        )
        .orderBy(asc(jeeps.plateNumber));

      return rows.map((row) => ({
        ...row,
        jeeps: alokasi
          .filter((unit) => unit.bookingId === row.booking.id)
          .map((unit) => ({
            id: unit.jeepId,
            name: unit.jeepName,
            plateNumber: unit.jeepPlate,
          })),
      }));
    }),

  /**
   * Jeep yang benar-benar bebas pada tanggal dan jam tertentu.
   * Yang sudah terpakai difilter lewat NOT EXISTS supaya admin tidak
   * pernah disodori pilihan yang akan ditolak.
   */
  getAvailableJeeps: adminProcedure
    .input(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        timeSlot: z.string().refine((v) => TIME_SLOT_VALUES.includes(v)),
      }),
    )
    .query(async ({ ctx, input }) => {
      const dateStr = typeof input.date === "string" ? input.date : new Date(input.date).toISOString().slice(0, 10);
      const clash = ctx.db
        .select({ one: sql`1` })
        .from(bookingAllocations)
        .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
        .where(
          and(
            eq(bookingAllocations.jeepId, jeeps.id),
            eq(bookings.bookingDate, dateStr),
            eq(bookings.timeSlot, input.timeSlot),
            inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES]),
          ),
        );

      return ctx.db
        .select()
        .from(jeeps)
        .where(and(eq(jeeps.status, "active"), sql`not ${exists(clash)}`))
        .orderBy(asc(jeeps.plateNumber));
    }),

  /**
   * AC-MANAJEMEN-2 dan AC-MANAJEMEN-3.
   * Pemeriksaan bentrok dan penyimpanan alokasi berada dalam satu
   * transaksi supaya dua admin yang menekan tombol bersamaan tidak
   * bisa menyelipkan Jeep yang sama.
   */
  assignJeep: adminProcedure
    .input(
      z.object({
        bookingId: z.string().uuid(),
        jeepId: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const [booking] = await tx
          .select()
          .from(bookings)
          .where(eq(bookings.id, input.bookingId))
          .for("update")
          .limit(1);

        if (!booking) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Pesanan tidak ditemukan",
          });
        }

        if (booking.status !== "paid" && booking.status !== "confirmed") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Jeep hanya bisa dialokasikan untuk pesanan yang sudah lunas",
          });
        }

        const [jeep] = await tx
          .select()
          .from(jeeps)
          .where(eq(jeeps.id, input.jeepId))
          .limit(1);

        if (!jeep) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Jeep tidak ditemukan",
          });
        }

        if (jeep.status !== "active") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Jeep ${jeep.plateNumber} sedang berstatus ${jeep.status}`,
          });
        }

        const conflicts = await tx
          .select({
            bookingCode: bookings.bookingCode,
            contactName: bookings.contactName,
          })
          .from(bookingAllocations)
          .innerJoin(bookings, eq(bookings.id, bookingAllocations.bookingId))
          .where(
            and(
              eq(bookingAllocations.jeepId, input.jeepId),
              eq(bookings.bookingDate, booking.bookingDate),
              eq(bookings.timeSlot, booking.timeSlot),
              ne(bookings.id, booking.id),
              inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES]),
            ),
          )
          .limit(1);

        const conflict = conflicts[0];
        if (conflict) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `Jeep ${jeep.plateNumber} sudah dipakai pesanan ${conflict.bookingCode} (${conflict.contactName}) di tanggal dan jam yang sama.`,
          });
        }

        const allocationId = randomUUID();
        await tx
          .insert(bookingAllocations)
          .values({ id: allocationId, bookingId: booking.id, jeepId: input.jeepId });

        await tx
          .update(bookings)
          .set({ status: "confirmed", updatedAt: new Date() })
          .where(eq(bookings.id, booking.id));

        // Jejak alokasi armada dicatat karena inilah titik yang
        // dipersengketakan kalau sampai terjadi bentrok di lapangan.
        await catatAudit(tx, {
          tableName: "booking_allocations",
          recordId: booking.id,
          action: "INSERT",
          newData: {
            bookingCode: booking.bookingCode,
            jeepPlate: jeep.plateNumber,
            bookingDate: booking.bookingDate,
            timeSlot: booking.timeSlot,
          },
          changedBy: ctx.user.id,
        });

        return {
          success: true as const,
          allocationId,
          jeepPlate: jeep.plateNumber,
        };
      });
    }),

  /** Membatalkan alokasi kalau admin salah pilih armada. */
  unassignJeep: adminProcedure
    .input(z.object({ bookingId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const dilepas = await tx
          .select({ jeepId: bookingAllocations.jeepId })
          .from(bookingAllocations)
          .where(eq(bookingAllocations.bookingId, input.bookingId));

        await tx
          .delete(bookingAllocations)
          .where(eq(bookingAllocations.bookingId, input.bookingId));

        await tx
          .update(bookings)
          .set({ status: "paid", updatedAt: new Date() })
          .where(eq(bookings.id, input.bookingId));

        await catatAudit(tx, {
          tableName: "booking_allocations",
          recordId: input.bookingId,
          action: "DELETE",
          oldData: { jeepIds: dilepas.map((unit) => unit.jeepId) },
          changedBy: ctx.user.id,
        });

        return { success: true as const };
      });
    }),

  getJeeps: adminProcedure.query(async ({ ctx }) => {
    return ctx.db.select().from(jeeps).orderBy(asc(jeeps.plateNumber));
  }),

  /** Cek apakah fitur sync DB tersedia (hanya dev yang punya MAIN_DATABASE_URL). */
  getSyncAvailability: adminProcedure.query(async () => {
    return { available: Boolean(env.MAIN_DATABASE_URL) };
  }),

  /**
   * Menarik data master (titik kumpul, paket, galeri, armada) dari
   * database produksi ke database dev. Hanya dipakai di lingkungan dev,
   * jadi dijaga lewat variabel MAIN_DATABASE_URL yang hanya diisi
   * di server dev.
   */
  syncFromMainDb: adminProcedure.mutation(async ({ ctx }) => {
    const { syncFromMainDb } = await import("@/lib/db/sync");

    if (!env.MAIN_DATABASE_URL) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message:
          "Sinkronisasi tidak tersedia di lingkungan ini (MAIN_DATABASE_URL belum diset).",
      });
    }

    const ringkasan = await syncFromMainDb();
    await ctx.db.transaction(async (tx) => {
      await catatAudit(tx, {
        tableName: "audit_logs",
        recordId: ctx.user.id,
        action: "UPDATE",
        newData: { ringkasan },
        changedBy: ctx.user.id,
      });
    });

    return ringkasan;
  }),

  /* =========== Master Data CRUD: Add-on Services =========== */

  getAddOns: adminProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(addOnServices)
      .where(isNull(addOnServices.deletedAt))
      .orderBy(asc(addOnServices.name));
  }),

  createAddOn: adminProcedure
    .input(
      z.object({
        name: z.string().min(2, "Nama layanan minimal 2 huruf").max(255),
        description: z.string().max(500).optional(),
        priceIdr: z.number().int().min(0, "Harga tidak boleh negatif"),
        pricingUnit: z.enum(["per_pax", "per_booking"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        await tx.insert(addOnServices).values({
          id,
          name: input.name,
          description: input.description ?? null,
          priceIdr: input.priceIdr,
          pricingUnit: input.pricingUnit,
          isActive: true,
        });
        await catatAudit(tx, {
          tableName: "add_on_services",
          recordId: id,
          action: "INSERT",
          newData: {
            name: input.name,
            priceIdr: input.priceIdr,
            pricingUnit: input.pricingUnit,
          },
          changedBy: ctx.user.id,
        });
      });
      return { id, success: true as const };
    }),

  updateAddOn: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(2).max(255),
        description: z.string().max(500).optional(),
        priceIdr: z.number().int().min(0),
        pricingUnit: z.enum(["per_pax", "per_booking"]),
        isActive: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(addOnServices)
          .set({
            name: input.name,
            description: input.description ?? null,
            priceIdr: input.priceIdr,
            pricingUnit: input.pricingUnit,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(addOnServices.id, input.id));
        await catatAudit(tx, {
          tableName: "add_on_services",
          recordId: input.id,
          action: "UPDATE",
          newData: {
            name: input.name,
            priceIdr: input.priceIdr,
            pricingUnit: input.pricingUnit,
            isActive: input.isActive,
          },
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  deleteAddOn: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(addOnServices)
          .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
          .where(eq(addOnServices.id, input.id));
        await catatAudit(tx, {
          tableName: "add_on_services",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /* ======================= vouchers ======================= */

  getVouchers: adminProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(vouchers)
      .where(isNull(vouchers.deletedAt))
      .orderBy(desc(vouchers.createdAt));
  }),

  createVoucher: adminProcedure
    .input(SKEMA_VOUCHER)
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      const code = seragamkanKode(input.code);
      await ctx.db.transaction(async (tx) => {
        await tx.insert(vouchers).values({
          id,
          code,
          description: input.description ?? null,
          discountType: input.discountType,
          discountValue: input.discountValue,
          maxDiscountIdr: input.maxDiscountIdr ?? null,
          minPax: input.minPax ?? null,
          minTotalIdr: input.minTotalIdr ?? null,
          quota: input.quota ?? null,
          validFrom: input.validFrom ?? null,
          validUntil: input.validUntil ?? null,
          isActive: input.isActive,
        });
        await catatAudit(tx, {
          tableName: "vouchers",
          recordId: id,
          action: "INSERT",
          newData: { code, discountType: input.discountType, discountValue: input.discountValue },
          changedBy: ctx.user.id,
        });
      });
      return { id, success: true as const };
    }),

  updateVoucher: adminProcedure
    .input(SKEMA_VOUCHER.and(z.object({ id: z.string().uuid() })))
    .mutation(async ({ ctx, input }) => {
      const code = seragamkanKode(input.code);
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(vouchers)
          .set({
            code,
            description: input.description ?? null,
            discountType: input.discountType,
            discountValue: input.discountValue,
            maxDiscountIdr: input.maxDiscountIdr ?? null,
            minPax: input.minPax ?? null,
            minTotalIdr: input.minTotalIdr ?? null,
            quota: input.quota ?? null,
            validFrom: input.validFrom ?? null,
            validUntil: input.validUntil ?? null,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(vouchers.id, input.id));
        await catatAudit(tx, {
          tableName: "vouchers",
          recordId: input.id,
          action: "UPDATE",
          newData: { code, discountType: input.discountType, discountValue: input.discountValue, isActive: input.isActive },
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /**
   * Soft delete: pesanan lama menyimpan kodenya sebagai snapshot, jadi
   * menghapus voucher tidak pernah mengubah pesanan yang sudah dibayar.
   */
  deleteVoucher: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(vouchers)
          .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
          .where(eq(vouchers.id, input.id));
        await catatAudit(tx, {
          tableName: "vouchers",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /* ====== Ubah status cepat tanpa membuka dialog edit ====== */

  /**
   * Mengubah status jual paket dari kartu daftar, tanpa mengirim ulang
   * seluruh isi paket. Prosedur terpisah dari updatePackage supaya menjeda
   * layanan tidak berisiko menimpa harga atau deskripsi dengan nilai basi
   * dari layar yang sudah lama terbuka.
   */
  ubahStatusPaket: adminProcedure
    .input(z.object({ id: z.string().uuid(), status: STATUS_PAKET }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(packages)
          .set({ status: input.status, updatedAt: new Date() })
          .where(and(eq(packages.id, input.id), isNull(packages.deletedAt)));

        await catatAudit(tx, {
          tableName: "packages",
          recordId: input.id,
          action: "UPDATE",
          newData: { status: input.status },
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /**
   * Add-on dan titik kumpul tetap dua keadaan saja. Keduanya tidak punya
   * halaman publik sendiri, jadi beda "dijeda" dan "tersembunyi" tidak ada
   * artinya di sana: sebuah layanan tambahan itu ditawarkan atau tidak.
   */
  ubahStatusAddOn: adminProcedure
    .input(z.object({ id: z.string().uuid(), isActive: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(addOnServices)
          .set({ isActive: input.isActive, updatedAt: new Date() })
          .where(
            and(
              eq(addOnServices.id, input.id),
              isNull(addOnServices.deletedAt),
            ),
          );

        await catatAudit(tx, {
          tableName: "add_on_services",
          recordId: input.id,
          action: "UPDATE",
          newData: { isActive: input.isActive },
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  ubahStatusTitikKumpul: adminProcedure
    .input(z.object({ id: z.string().uuid(), isActive: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(meetingPoints)
          .set({ isActive: input.isActive, updatedAt: new Date() })
          .where(
            and(
              eq(meetingPoints.id, input.id),
              isNull(meetingPoints.deletedAt),
            ),
          );

        await catatAudit(tx, {
          tableName: "meeting_points",
          recordId: input.id,
          action: "UPDATE",
          newData: { isActive: input.isActive },
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /* =========== Master Data CRUD: Packages =========== */

  getPackages: adminProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(packages)
      .where(isNull(packages.deletedAt))
      .orderBy(asc(packages.pricePerPaxIdr));
  }),

  createPackage: adminProcedure
    .input(
      z.object({
        name: z.string().min(2).max(255),
        slug: z
          .string()
          .min(2)
          .max(255)
          .regex(/^[a-z0-9-]+$/, "Slug hanya huruf kecil, angka, dan strip"),
        description: z.string().max(1000).optional(),
        durationHours: z.number().int().min(1).max(48),
        pricePerPaxIdr: z.number().int().min(0),
        minPax: z.number().int().min(1).default(3),
        maxPax: z.number().int().min(1).max(500).default(100),
        status: STATUS_PAKET.default("aktif"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        await tx.insert(packages).values({
          id,
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
          durationHours: input.durationHours,
          pricePerPaxIdr: input.pricePerPaxIdr,
          minPax: input.minPax,
          maxPax: input.maxPax,
          status: input.status,
        });
        await catatAudit(tx, {
          tableName: "packages",
          recordId: id,
          action: "INSERT",
          newData: { name: input.name, slug: input.slug },
          changedBy: ctx.user.id,
        });
      });
      return { id, success: true as const };
    }),

  updatePackage: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(2).max(255),
        slug: z.string().min(2).max(255),
        description: z.string().max(1000).optional(),
        durationHours: z.number().int().min(1).max(48),
        pricePerPaxIdr: z.number().int().min(0),
        minPax: z.number().int().min(1),
        maxPax: z.number().int().min(1).max(500),
        status: STATUS_PAKET,
        /**
         * Detail halaman paket: linimasa perjalanan dan daftar termasuk /
         * belum termasuk. Array kosong berarti "belum diisi" dan disimpan
         * NULL supaya halaman publik jatuh ke daftar bawaannya.
         */
        itinerary: z
          .array(
            z.object({
              judul: z.string().trim().min(2).max(255),
              deskripsi: z.string().trim().max(500).optional(),
            }),
          )
          .max(20)
          .optional(),
        included: z.array(z.string().trim().min(2).max(255)).max(20).optional(),
        notIncluded: z
          .array(z.string().trim().min(2).max(255))
          .max(20)
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(packages)
          .set({
            name: input.name,
            slug: input.slug,
            description: input.description ?? null,
            durationHours: input.durationHours,
            pricePerPaxIdr: input.pricePerPaxIdr,
            minPax: input.minPax,
            maxPax: input.maxPax,
            status: input.status,
            itinerary: input.itinerary?.length ? input.itinerary : null,
            included: input.included?.length ? input.included : null,
            notIncluded: input.notIncluded?.length ? input.notIncluded : null,
            updatedAt: new Date(),
          })
          .where(eq(packages.id, input.id));
        await catatAudit(tx, {
          tableName: "packages",
          recordId: input.id,
          action: "UPDATE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  getPackageDetailAdmin: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const [pkg] = await ctx.db
        .select()
        .from(packages)
        .where(and(eq(packages.id, input.id), isNull(packages.deletedAt)));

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

      return { pkg, images };
    }),

  addPackageImage: adminProcedure
    .input(
      z.object({
        packageId: z.string().uuid(),
        imageUrl: z.string().min(1).max(1024),
        alt: z.string().max(255).optional(),
        isPrimary: z.boolean().default(false),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        const existing = await tx
          .select({ count: count() })
          .from(packageGalleries)
          .where(eq(packageGalleries.packageId, input.packageId));

        const sortOrder = existing[0]?.count ?? 0;

        if (input.isPrimary) {
          await tx
            .update(packageGalleries)
            .set({ isPrimary: false })
            .where(eq(packageGalleries.packageId, input.packageId));
        }

        await tx.insert(packageGalleries).values({
          id,
          packageId: input.packageId,
          imageUrl: input.imageUrl,
          alt: input.alt ?? null,
          isPrimary: input.isPrimary,
          sortOrder,
        });

        await catatAudit(tx, {
          tableName: "package_galleries",
          recordId: id,
          action: "INSERT",
          newData: { packageId: input.packageId, imageUrl: input.imageUrl },
          changedBy: ctx.user.id,
        });
      });

      return { id, success: true as const };
    }),

  addPackageImagesBatch: adminProcedure
    .input(
      z.object({
        packageId: z.string().uuid(),
        imageUrls: z.array(z.string().min(1).max(1024)).min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const existing = await tx
          .select({ count: count() })
          .from(packageGalleries)
          .where(eq(packageGalleries.packageId, input.packageId));

        const startSortOrder = existing[0]?.count ?? 0;
        const hasPrimary = (
          await tx
            .select({ count: count() })
            .from(packageGalleries)
            .where(
              and(
                eq(packageGalleries.packageId, input.packageId),
                eq(packageGalleries.isPrimary, true),
              ),
            )
        )[0]?.count ?? 0;

        for (let i = 0; i < input.imageUrls.length; i += 1) {
          const id = randomUUID();
          const imageUrl = input.imageUrls[i]!;
          const isPrimary = hasPrimary === 0 && i === 0;

          await tx.insert(packageGalleries).values({
            id,
            packageId: input.packageId,
            imageUrl,
            alt: null,
            isPrimary,
            sortOrder: startSortOrder + i,
          });
        }

        await catatAudit(tx, {
          tableName: "package_galleries",
          recordId: input.packageId,
          action: "INSERT",
          newData: { count: input.imageUrls.length },
          changedBy: ctx.user.id,
        });
      });

      return { success: true as const };
    }),

  removePackageImage: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const [target] = await tx
          .select()
          .from(packageGalleries)
          .where(eq(packageGalleries.id, input.id));

        if (!target) return;

        await tx
          .delete(packageGalleries)
          .where(eq(packageGalleries.id, input.id));

        if (target.isPrimary) {
          const [nextPrimary] = await tx
            .select()
            .from(packageGalleries)
            .where(eq(packageGalleries.packageId, target.packageId))
            .orderBy(asc(packageGalleries.sortOrder))
            .limit(1);

          if (nextPrimary) {
            await tx
              .update(packageGalleries)
              .set({ isPrimary: true })
              .where(eq(packageGalleries.id, nextPrimary.id));
          }
        }

        await catatAudit(tx, {
          tableName: "package_galleries",
          recordId: input.id,
          action: "DELETE",
          oldData: { packageId: target.packageId, imageUrl: target.imageUrl },
          changedBy: ctx.user.id,
        });
      });

      return { success: true as const };
    }),

  setPackagePrimaryImage: adminProcedure
    .input(z.object({ id: z.string().uuid(), packageId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(packageGalleries)
          .set({ isPrimary: false })
          .where(eq(packageGalleries.packageId, input.packageId));

        await tx
          .update(packageGalleries)
          .set({ isPrimary: true })
          .where(eq(packageGalleries.id, input.id));

        await catatAudit(tx, {
          tableName: "package_galleries",
          recordId: input.id,
          action: "UPDATE",
          newData: { isPrimary: true },
          changedBy: ctx.user.id,
        });
      });

      return { success: true as const };
    }),

  deletePackage: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(packages)
          .set({
            deletedAt: new Date(),
            status: "tersembunyi",
            updatedAt: new Date(),
          })
          .where(eq(packages.id, input.id));
        await catatAudit(tx, {
          tableName: "packages",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /* =========== Master Data CRUD: Jeeps =========== */

  getJeepsAdmin: adminProcedure.query(async ({ ctx }) => {
    const armada = await ctx.db
      .select()
      .from(jeeps)
      .where(isNull(jeeps.deletedAt))
      .orderBy(asc(jeeps.plateNumber));

    if (armada.length === 0) return [];

    // Satu query untuk seluruh foto, bukan satu query per unit.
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

    return armada.map((unit) => ({
      ...unit,
      images: perUnit.get(unit.id) ?? [],
    }));
  }),

  /** Menyimpan beberapa foto sekaligus sesudah diunggah lewat /api/upload. */
  tambahFotoJeep: adminProcedure
    .input(
      z.object({
        jeepId: z.string().uuid(),
        imageUrls: z.array(z.string().min(1).max(1024)).min(1).max(10),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [terakhir] = await ctx.db
        .select({ urutan: jeepGalleries.sortOrder })
        .from(jeepGalleries)
        .where(eq(jeepGalleries.jeepId, input.jeepId))
        .orderBy(desc(jeepGalleries.sortOrder))
        .limit(1);

      const mulai = (terakhir?.urutan ?? -1) + 1;

      await ctx.db.transaction(async (tx) => {
        await tx.insert(jeepGalleries).values(
          input.imageUrls.map((imageUrl, i) => ({
            id: randomUUID(),
            jeepId: input.jeepId,
            imageUrl,
            sortOrder: mulai + i,
          })),
        );

        await catatAudit(tx, {
          tableName: "jeep_galleries",
          recordId: input.jeepId,
          action: "INSERT",
          newData: { jumlah: input.imageUrls.length },
          changedBy: ctx.user.id,
        });
      });

      return { success: true as const };
    }),

  hapusFotoJeep: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      const [gambar] = await ctx.db
        .select()
        .from(jeepGalleries)
        .where(eq(jeepGalleries.id, input.id))
        .limit(1);

      if (!gambar) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Foto tidak ditemukan" });
      }

      await ctx.db.transaction(async (tx) => {
        await tx.delete(jeepGalleries).where(eq(jeepGalleries.id, input.id));
        await catatAudit(tx, {
          tableName: "jeep_galleries",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });

      // Berkasnya ikut dihapus supaya disk tidak penuh oleh gambar yatim.
      // Dijalankan SESUDAH barisnya hilang: kalau urutannya dibalik dan
      // transaksinya gagal, barisnya tertinggal menunjuk berkas yang sudah
      // tidak ada.
      const { hapusBerkasUnggahan } = await import("@/lib/upload");
      await hapusBerkasUnggahan(gambar.imageUrl);

      return { success: true as const };
    }),

  /** Riwayat servis satu unit, terbaru dulu. */
  getServisJeep: adminProcedure
    .input(z.object({ jeepId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      return ctx.db
        .select()
        .from(jeepMaintenances)
        .where(eq(jeepMaintenances.jeepId, input.jeepId))
        .orderBy(desc(jeepMaintenances.tanggal), desc(jeepMaintenances.createdAt))
        .limit(20);
    }),

  catatServisJeep: adminProcedure
    .input(
      z.object({
        jeepId: z.string().uuid(),
        tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal salah"),
        jenis: z.enum(["rutin", "perbaikan", "ban", "lainnya"]),
        biayaIdr: z.number().int().min(0),
        catatan: z.string().max(1000).optional(),
        servisBerikutnya: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        await tx.insert(jeepMaintenances).values({
          id,
          jeepId: input.jeepId,
          tanggal: input.tanggal,
          jenis: input.jenis,
          biayaIdr: input.biayaIdr,
          catatan: input.catatan ?? null,
          servisBerikutnya: input.servisBerikutnya ?? null,
          dicatatOleh: ctx.user.id,
        });

        await catatAudit(tx, {
          tableName: "jeep_maintenances",
          recordId: id,
          action: "INSERT",
          newData: { jeepId: input.jeepId, jenis: input.jenis },
          changedBy: ctx.user.id,
        });
      });

      return { id, success: true as const };
    }),

  hapusServisJeep: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx.delete(jeepMaintenances).where(eq(jeepMaintenances.id, input.id));
        await catatAudit(tx, {
          tableName: "jeep_maintenances",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  ubahTampilPublikJeep: adminProcedure
    .input(z.object({ id: z.string().uuid(), tampilPublik: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(jeeps)
          .set({ tampilPublik: input.tampilPublik, updatedAt: new Date() })
          .where(and(eq(jeeps.id, input.id), isNull(jeeps.deletedAt)));

        await catatAudit(tx, {
          tableName: "jeeps",
          recordId: input.id,
          action: "UPDATE",
          newData: { tampilPublik: input.tampilPublik },
          changedBy: ctx.user.id,
        });
      });

      return { success: true as const };
    }),

  createJeep: adminProcedure
    .input(
      z.object({
        plateNumber: z.string().min(2).max(20),
        name: z.string().min(2).max(100),
        capacity: z.number().int().min(1).max(20).default(4),
        status: z.enum(["active", "maintenance", "retired"]).default("active"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        await tx.insert(jeeps).values({
          id,
          plateNumber: input.plateNumber,
          name: input.name,
          capacity: input.capacity,
          status: input.status,
        });
        await catatAudit(tx, {
          tableName: "jeeps",
          recordId: id,
          action: "INSERT",
          newData: { plateNumber: input.plateNumber, name: input.name },
          changedBy: ctx.user.id,
        });
      });
      return { id, success: true as const };
    }),

  updateJeep: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        plateNumber: z.string().min(2).max(20),
        name: z.string().min(2).max(100),
        capacity: z.number().int().min(1).max(20),
        status: z.enum(["active", "maintenance", "retired"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(jeeps)
          .set({
            plateNumber: input.plateNumber,
            name: input.name,
            capacity: input.capacity,
            status: input.status,
            updatedAt: new Date(),
          })
          .where(eq(jeeps.id, input.id));
        await catatAudit(tx, {
          tableName: "jeeps",
          recordId: input.id,
          action: "UPDATE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  deleteJeep: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(jeeps)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(jeeps.id, input.id));
        await catatAudit(tx, {
          tableName: "jeeps",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  /* =========== Master Data CRUD: Meeting Points =========== */

  getMeetingPointsAdmin: adminProcedure.query(async ({ ctx }) => {
    return ctx.db
      .select()
      .from(meetingPoints)
      .where(isNull(meetingPoints.deletedAt))
      .orderBy(asc(meetingPoints.name));
  }),

  createMeetingPoint: adminProcedure
    .input(
      z.object({
        name: z.string().min(2).max(255),
        address: z.string().max(500).optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        isActive: z.boolean().default(true),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const id = randomUUID();
      await ctx.db.transaction(async (tx) => {
        await tx.insert(meetingPoints).values({
          id,
          name: input.name,
          address: input.address ?? null,
          latitude: input.latitude.toFixed(6),
          longitude: input.longitude.toFixed(6),
          isActive: input.isActive,
        });
        await catatAudit(tx, {
          tableName: "meeting_points",
          recordId: id,
          action: "INSERT",
          newData: { name: input.name },
          changedBy: ctx.user.id,
        });
      });
      return { id, success: true as const };
    }),

  updateMeetingPoint: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        name: z.string().min(2).max(255),
        address: z.string().max(500).optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        isActive: z.boolean(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(meetingPoints)
          .set({
            name: input.name,
            address: input.address ?? null,
            latitude: input.latitude.toFixed(6),
            longitude: input.longitude.toFixed(6),
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(meetingPoints.id, input.id));
        await catatAudit(tx, {
          tableName: "meeting_points",
          recordId: input.id,
          action: "UPDATE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),

  deleteMeetingPoint: adminProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(meetingPoints)
          .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
          .where(eq(meetingPoints.id, input.id));
        await catatAudit(tx, {
          tableName: "meeting_points",
          recordId: input.id,
          action: "DELETE",
          changedBy: ctx.user.id,
        });
      });
      return { success: true as const };
    }),
});
