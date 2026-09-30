import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";

import { bookings, packages, reviews } from "@/lib/db/schema";
import {
  adminProcedure,
  protectedProcedure,
  publicProcedure,
  router,
} from "../trpc";

/**
 * Ulasan hanya boleh ditulis setelah tamu benar-benar membayar dan
 * tanggal tripnya sudah lewat. "pending" dan "awaiting_payment" berarti
 * belum ada transaksi; "cancelled" berarti tripnya tidak pernah terjadi.
 */
const STATUS_BOLEH_ULAS = ["paid", "confirmed", "completed"] as const;

const skemaSimpan = z.object({
  bookingId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

export const reviewRouter = router({
  /**
   * Ulasan tayang untuk satu paket, plus agregatnya. Publik: dipakai
   * halaman detail paket dan AggregateRating di data terstruktur, jadi
   * angkanya dijamin berasal dari baris yang sama dengan yang dirender.
   */
  byPaket: publicProcedure
    .input(
      z.object({
        packageId: z.string().uuid(),
        limit: z.number().int().min(1).max(20).default(6),
      }),
    )
    .query(async ({ ctx, input }) => {
      const kondisi = and(
        eq(reviews.packageId, input.packageId),
        eq(reviews.status, "tayang"),
      );

      const [daftar, [agregat]] = await Promise.all([
        ctx.db
          .select({
            id: reviews.id,
            rating: reviews.rating,
            comment: reviews.comment,
            authorName: reviews.authorName,
            createdAt: reviews.createdAt,
          })
          .from(reviews)
          .where(kondisi)
          .orderBy(desc(reviews.createdAt))
          .limit(input.limit),
        ctx.db
          .select({
            jumlah: sql<number>`COUNT(*)`,
            rataRata: sql<number>`COALESCE(AVG(${reviews.rating}), 0)`,
          })
          .from(reviews)
          .where(kondisi),
      ]);

      return {
        daftar,
        jumlah: Number(agregat?.jumlah ?? 0),
        // Satu desimal cukup; menampilkan 4.3333 cuma berisik.
        rataRata: Math.round(Number(agregat?.rataRata ?? 0) * 10) / 10,
      };
    }),

  /**
   * Agregat rating semua paket sekali jalan, untuk bintang di kartu paket
   * beranda. Satu query GROUP BY, bukan satu query per kartu.
   */
  ringkasanSemuaPaket: publicProcedure.query(async ({ ctx }) => {
    const baris = await ctx.db
      .select({
        packageId: reviews.packageId,
        jumlah: sql<number>`COUNT(*)`,
        rataRata: sql<number>`COALESCE(AVG(${reviews.rating}), 0)`,
      })
      .from(reviews)
      .where(eq(reviews.status, "tayang"))
      .groupBy(reviews.packageId);

    return baris.map((b) => ({
      packageId: b.packageId,
      jumlah: Number(b.jumlah),
      rataRata: Math.round(Number(b.rataRata) * 10) / 10,
    }));
  }),

  /**
   * Booking milik tamu yang sudah bisa diulas, beserta ulasan yang sudah
   * pernah ia tulis. Dipakai halaman "Pesanan saya".
   */
  milikSaya: protectedProcedure.query(async ({ ctx }) => {
    const today = new Date().toISOString().slice(0, 10);

    const bisaDiulas = await ctx.db
      .select({
        bookingId: bookings.id,
        bookingCode: bookings.bookingCode,
        bookingDate: bookings.bookingDate,
        packageName: packages.name,
      })
      .from(bookings)
      .innerJoin(packages, eq(packages.id, bookings.packageId))
      .where(
        and(
          eq(bookings.userId, ctx.user.id),
          inArray(bookings.status, [...STATUS_BOLEH_ULAS]),
          sql`${bookings.bookingDate} <= ${today}`,
        ),
      )
      .orderBy(desc(bookings.bookingDate));

    const ulasanSaya = await ctx.db
      .select()
      .from(reviews)
      .where(eq(reviews.userId, ctx.user.id));

    return { bisaDiulas, ulasanSaya };
  }),

  /**
   * Membuat atau memperbarui ulasan untuk booking milik sendiri.
   * Kepemilikan dicek di server; bookingId dari klien tidak dipercaya.
   */
  simpan: protectedProcedure
    .input(skemaSimpan)
    .mutation(async ({ ctx, input }) => {
      const [booking] = await ctx.db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.id, input.bookingId),
            eq(bookings.userId, ctx.user.id),
          ),
        )
        .limit(1);

      if (!booking) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Pesanan tidak ditemukan",
        });
      }

      const today = new Date().toISOString().slice(0, 10);
      const sudahLewat = booking.bookingDate <= today;
      const statusSah = (STATUS_BOLEH_ULAS as readonly string[]).includes(
        booking.status,
      );

      if (!statusSah || !sudahLewat) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Ulasan baru bisa ditulis setelah trip selesai dan pembayaran lunas",
        });
      }

      const comment = input.comment ? input.comment : null;

      const [sudahAda] = await ctx.db
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.bookingId, booking.id))
        .limit(1);

      if (sudahAda) {
        // Edit kembali ke antrean moderasi: teks baru belum pernah dilihat
        // pengelola, jadi tidak boleh langsung tayang.
        await ctx.db
          .update(reviews)
          .set({
            rating: input.rating,
            comment,
            authorName: ctx.user.name,
            status: "menunggu",
            updatedAt: new Date(),
          })
          .where(eq(reviews.id, sudahAda.id));
        return { id: sudahAda.id, diperbarui: true };
      }

      const id = randomUUID();
      await ctx.db.insert(reviews).values({
        id,
        bookingId: booking.id,
        userId: ctx.user.id,
        packageId: booking.packageId,
        rating: input.rating,
        comment,
        authorName: ctx.user.name,
      });
      return { id, diperbarui: false };
    }),

  /** Antrean moderasi pengelola, terbaru dulu. */
  daftarAdmin: adminProcedure
    .input(
      z
        .object({
          status: z.enum(["menunggu", "tayang", "ditolak"]).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      return ctx.db
        .select({
          review: reviews,
          packageName: packages.name,
          bookingCode: bookings.bookingCode,
        })
        .from(reviews)
        .innerJoin(packages, eq(packages.id, reviews.packageId))
        .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
        .where(input?.status ? eq(reviews.status, input.status) : undefined)
        .orderBy(desc(reviews.createdAt))
        .limit(100);
    }),

  /** Menayangkan atau menolak satu ulasan. */
  moderasi: adminProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        status: z.enum(["tayang", "ditolak"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [review] = await ctx.db
        .select({ id: reviews.id })
        .from(reviews)
        .where(eq(reviews.id, input.id))
        .limit(1);

      if (!review) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Ulasan tidak ditemukan",
        });
      }

      await ctx.db
        .update(reviews)
        .set({ status: input.status, updatedAt: new Date() })
        .where(eq(reviews.id, input.id));

      return { ok: true };
    }),
});
