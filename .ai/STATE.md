# STATE - Offroad Garut
Diperbarui: 2026-12-27 oleh claude-opus-5-6 (Claude Code)

## Ini apa
Platform pemesanan B2C untuk wisata offroad Jeep di Garut. Next.js 15 App Router,
tRPC v11, Drizzle ORM di MariaDB/MySQL, Better-auth, Midtrans Snap, Fonnte WA.
Dua lingkungan hidup di cPanel shared hosting (`my.arkanova.id`, akun `jabnet`):
produksi `garutoffroad.com` dan staging `dev.garutoffroad.com`.

## Cara menjalankan dan memverifikasi
```bash
npm run dev          # server pengembangan
npm run typecheck    # wajib 0 error sebelum commit
npm run lint         # wajib bersih sebelum commit
npm run test         # uji penerimaan, butuh database yang sudah di-seed
npm run build        # wajib sukses sebelum deploy
node scripts/migrasi.cjs  # terapkan migrasi drizzle/*.sql secara manual
```
Deploy TIDAK PERNAH membangun di server. GitHub Actions membangun lalu menulis
hasilnya ke branch `build-main` / `build-dev`; server hanya memasangnya.

## Berjalan
- Produksi dan staging dua-duanya di branch masing-masing (`main` dan `dev`).
- BARU (di dev, belum dirilis): ulasan pelanggan bermoderasi (+AggregateRating),
  halaman kebijakan pembatalan & S-K, itinerary per paket + editor admin, tautan
  sosial footer dari /seo, GA4 opsional (`NEXT_PUBLIC_GA_ID`), kode promo
  (Master Data > Kode Promo), ketersediaan per slot dengan sisa kursi, dan
  batal/pindah jadwal mandiri di Pesanan Saya. Lihat PROGRESS 2026-10-01.
- Migrasi baru: `0010` (reviews + detail paket), `0011` (vouchers). Sudah
  diterapkan di DB dev; produksi/staging menerapkannya otomatis saat boot.

## Sedang dikerjakan
- Tidak ada yang setengah jalan. Langkah berikutnya yang masuk akal: minta pemilik
  mengesahkan isi draf kebijakan (lihat Terhambat), lalu rilis dev ke staging.

## Terhambat, butuh manusia
- **Isi kebijakan pembatalan & S-K masih DRAF buatan agen.** Angka 24 jam, aturan
  refund, dan ketentuan cuaca di `src/lib/kebijakan.ts` wajib dikonfirmasi Pak Asep
  SEBELUM rilis ke produksi. Batas 24 jam itu juga dipakai tombol batal/pindah
  jadwal mandiri (konstanta `BATAS_JAM_PEMBATALAN`).
- **Port MySQL 3306 masih terbuka ke seluruh internet.** Butuh hoster (Hideki).
- **Pendaftaran mandiri email + kata sandi masih terbuka.** Perlu keputusan pemilik.
- **`NEXT_PUBLIC_GA_ID` belum diisi** di produksi (dan ID GA4-nya belum dibuat).

## Jebakan
1. **Migrasi terikat ke checkout git, aplikasi terikat ke branch build.**
   `server.js` memanggil `terapkanMigrasi()` di SETIAP boot Passenger.
2. **`npm ci` menghapus `node_modules` LEBIH DULU, baru memvalidasi.**
3. **Docroot sama dengan app root di kedua repo.**
4. **`node` tidak ada di PATH shell non-interaktif di server.**
5. **Diskon voucher dihitung HANYA di server** (`src/lib/voucher.ts` +
   `createBooking`); pratinjau klien cuma tampilan. Jangan pernah memindahkan
   perhitungannya ke klien. Kuota diklaim lewat UPDATE berkondisi di transaksi.

## Baru saja disentuh
- 2026-12-27 (claude-opus-5-6): `src/lib/db/status-pesanan.ts`, satu-satunya pintu untuk membatalkan pesanan; jangan
  menulis `status: "cancelled"` di tempat lain, kuota voucher tidak akan kembali. `main` sudah digabung ke `dev`.
- Skema + migrasi: `src/lib/db/schema.ts`, `drizzle/0010_*.sql`, `drizzle/0011_*.sql`
- Router: `src/server/routers/review.ts` (baru), `booking.ts`, `admin.ts`, `_app.ts`
- Kebijakan: `src/lib/kebijakan.ts` (baru), `src/app/(public)/kebijakan-pembatalan/`,
  `src/app/(public)/syarat-ketentuan/`
- Analitik: `src/lib/analytics.ts`, `src/components/shared/analytics.tsx`, `src/env.ts`
- UI: footer, package-list, paket/[slug], booking (form+page), pesanan-saya,
  ticket/[order_id], admin (header, ulasan-client, vouchers-manager,
  package-editor-client), `src/components/ui/rating-stars.tsx`
- Uji: `src/test/voucher.test.ts` (baru)

## Security audit 2026-12-04 (by claude-sonnet-5-5 (Claude Code))
Fix is on main as fe12480 (better-auth 1.7 bump, headers, timingSafeEqual). Local dev does not have it yet. NOT deployed.
Live super admin rows were reset to the owner's password (hashed, verified with Hash::check); old hashes are backed up owner-only under ~/backups/security-audit-2026-12/ on the server account.
Full findings and the credential rotation list: SECURITY-AUDIT-2026-12.md (in the Website workspace folder, outside any repo)
Open: (1) A super admin must click /pembaruan, then check that the login page renders and test one Midtrans payment. (2) Reset the 3 better-auth scrypt super admin accounts: set-super-admin.cjs only creates accounts, so a direct hash write is needed (owner decision pending). (3) Merge main into dev so dev carries the security fix (dev also holds unreleased commits and an unapproved cancellation-policy draft; do not release those). (4) Public repo: secrets remain in history; rewrite needs the owner's OK.
