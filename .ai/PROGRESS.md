## 2026-12-27 - Kuota voucher, gabung perbaikan keamanan, paket tidak terpakai
**Agen:** claude-opus-5-6 (Claude Code) | **Status:** selesai di `dev`, TIDAK dipasang di staging maupun produksi
**Kenapa:** Kuota voucher tidak pernah kembali saat pesanan batal; `dev` belum memuat pengerasan webhook dari `main`.
**Perubahan:** `src/lib/db/status-pesanan.ts` jadi satu pintu pembatalan (tamu, webhook, sinkronisasi), kuota kembali tepat
satu kali; pembayaran yang masuk setelah batal memakai kuotanya lagi. `origin/main` (`fe12480`) digabung ke `dev`.
`react-hook-form` dan kunci `swcMinify` dihapus, tombol akun 44px. Modul R2 dibiarkan: pilihannya milik pemilik.
**Terverifikasi:** 182 test lulus di MariaDB sekali pakai, typecheck, lint dan build bersih.
**Catatan:** Rilis dev tetap menunggu pemilik mengesahkan isi kebijakan pembatalan.

## 2026-12-04 - Security audit 2026-12-04
**Agent:** claude-sonnet-5-5 (Claude Code) | **Status:** see below
**Why:** An outside party reported a security flaw on one or more Jabnet sites; the whole estate was audited.
**Changes:** Fix is on main as fe12480 (better-auth 1.7 bump, headers, timingSafeEqual). Local dev does not have it yet. NOT deployed.
**Files:** see the commit named above
**Verified:** live probes re-run after deploy (see the audit report); Live super admin rows were reset to the owner's password (hashed, verified with Hash::check); old hashes are backed up owner-only under ~/backups/security-audit-2026-12/ on the server account.
**Notes:** Open items are in TODO.md. Report: SECURITY-AUDIT-2026-12.md (in the Website workspace folder, outside any repo)

## 2026-12-04 - Audit keamanan: header, webhook Midtrans, fixture PIN
**Agen:** claude-sonnet-5-5 (Claude Code) | **Status:** selesai (branch `security-audit-2026-12`, belum dirilis)
**Kenapa:** Laporan pihak luar atas salah satu situs; audit lokal repo ini.
**Perubahan:** header keamanan di `next.config.ts` (tanpa CSP karena Snap dan GA); tanda tangan webhook Midtrans
dibandingkan dengan `timingSafeEqual` dan `gross_amount` wajib sama dengan `totalIdr` booking (400 jika beda);
PIN fixture `pin-ganti.test.ts` diacak per run; `npm audit fix` tanpa `--force` (lockfile saja, termasuk next 15.5.29, better-auth 1.7.29).
**Terverifikasi:** typecheck 0 error, lint bersih, 179/179 test, build sukses.

## 2026-10-01 - Paket kepercayaan, GA4, kode promo, dan swalayan pesanan
**Agen:** claude-fable-5 (Claude Code) | **Status:** selesai
**Kenapa:** Riset perbandingan dengan situs pemesanan tur lain (Klook/GetYourGuide/
Pelago dan operator jeep Merapi) menunjukkan situs ini unggul di alur pesan tapi
kosong di sinyal kepercayaan dan alat pemasaran. Pemilik menyetujui keempat tingkat
perbaikan sekaligus.
**Perubahan:**
- Ulasan pelanggan: tabel `reviews` terikat booking lunas yang tripnya sudah lewat,
  moderasi pengelola di `/ulasan` (tab admin baru), bintang di kartu paket dan
  halaman detail, AggregateRating masuk JSON-LD Product dari agregat yang sama.
- Halaman `/kebijakan-pembatalan` dan `/syarat-ketentuan` (server-rendered, masuk
  sitemap, tautan footer), lencana kebijakan di kartu harga paket dan form booking.
  ISI KEBIJAKAN MASIH DRAF, wajib dikonfirmasi pemilik (lihat TODO).
- Itinerary + daftar termasuk/belum termasuk per paket (kolom JSON di `packages`,
  editor di halaman edit paket admin, linimasa di halaman detail; daftar lama jadi
  fallback), seed 3 paket diisi itinerary realistis.
- Footer: tautan sosial diturunkan dari `sameAs` pengaturan /seo, target sentuh
  44px, tautan kebijakan.
- GA4 opsional lewat `NEXT_PUBLIC_GA_ID` (tanpa dependensi baru; skrip tidak dimuat
  kalau kosong). Event corong: view_item, begin_checkout, add_payment_info,
  purchase, pembayaran_batal.
- Kode promo: tabel `vouchers` + snapshot `voucher_code`/`discount_idr` di
  bookings, CRUD admin di Master Data tab "Kode Promo", input kode di form booking
  dengan pratinjau; diskon SELALU dihitung ulang server, kuota diklaim lewat UPDATE
  berkondisi anti-balapan, diskon masuk item minus di Midtrans.
- Ketersediaan per slot: `getAvailability` kini menghitung sisa kursi per
  tanggal+jam untuk SEMUA paket (armada dipakai bersama); form menampilkan sisa
  kursi dan menonaktifkan slot penuh.
- Batal/pindah jadwal mandiri di Pesanan Saya mengikuti batas 24 jam dari
  `src/lib/kebijakan.ts` (sumber yang sama dengan halaman kebijakan); alokasi Jeep
  dilepas, pemilik dinotifikasi lewat Fonnte, refund tetap manual.
- Perbaikan TODO lama: `/ulasan` masuk middleware + robots (tes seo.test.ts yang
  menangkapnya), target sentuh footer; isu dua-h1 landing TIDAK terreproduksi lagi
  (diukur ulang di Chrome 360/768/1280, h1 selalu tepat satu).
**File:** drizzle/0010, drizzle/0011, src/lib/db/schema.ts, src/lib/kebijakan.ts,
src/lib/voucher.ts, src/lib/analytics.ts, src/server/routers/review.ts,
src/server/routers/booking.ts, src/server/routers/admin.ts, halaman kebijakan,
komponen ulasan/voucher/ubah-pesanan, footer, sitemap, middleware, seed,
src/test/voucher.test.ts.
**Verified:** typecheck 0 error, lint bersih, 173 tes lolos (18 file), build sukses,
migrasi jalan di DB dev, dicek di Chrome headless asli pada 360/768/1280 (beranda,
detail paket, dua halaman kebijakan: satu h1, nol overflow, konsol bersih), halaman
admin /ulasan dan tab Kode Promo dicek setelah login admin.
**Catatan:** Alur bayar penuh dengan voucher belum diuji end-to-end terhadap
Midtrans sandbox (butuh kunci sandbox di CI, sudah tercatat di TODO lama). DP (uang
muka) sengaja ditunda, butuh aturan bisnis pemilik.

## 2026-08-29 - Simplifikasi teks Hero dan Galeri grid berotasi (rolling)
**Agen:** opencode (MAIN-COMBO) | **Status:** selesai
**Kenapa:** User meminta teks Hero yang lebih ringkas dan bermakna tentang offroad Garut, serta galeri gambar responsif bento grid di `id="galeri"` yang tidak statis dan berotasi otomatis setiap x detik dengan foto yang bisa dikelola oleh staff via Admin.
**Perubahan:**
- Menyederhanakan teks judul dan subjudul di `src/components/landing/hero.tsx`.
- Membuat komponen client `GalleryGridClient` (`src/components/landing/gallery-grid-client.tsx`) untuk memutar item galeri publik secara berkala (default 4 detik).
- Mengubah limit query `getPublicGalleryItems` dari 12 ke 20 di `src/server/routers/gallery.ts` agar galeri memiliki persediaan foto untuk dirotasi.
- Memperbarui `src/components/landing/gallery.tsx` untuk menyuplai foto dari DB/fallback ke `GalleryGridClient`.
**File:** src/components/landing/hero.tsx, src/components/landing/gallery.tsx, src/components/landing/gallery-grid-client.tsx, src/server/routers/gallery.ts
**Verified:** `npm run typecheck` 0 error, `npm run lint` bersih.

## 2026-08-24 - Fix price input parsing for formatted IDR (150.000 -> 150000)
**Agen:** opencode (MAIN-COMBO) | **Status:** selesai
**Kenapa:** Input harga menggunakan <Input type="number"> yang menginterpretasikan titik sebagai pemisah desimal, sehingga "150.000" menjadi 150.0 (150). Ini menyebabkan kesalahan saat memasukkan harga dengan format ribuan Indonesia (titik sebagai pemisah ribuan).
**Perubahan:**
- Tambahkan komponen CurrencyInput di src/components/ui/input.tsx dengan fungsi formatNumberInput dan parseFormattedNumber.
- Ganti semua input harga di master data (addon, paket, editor paket, servis jeep) dengan CurrencyInput.
- Tambahkan unit test src/test/currency-input.test.ts untuk memastikan fungsi format dan parsing bekerja dengan benar.
**File:** src/components/ui/input.tsx, src/components/admin/master-data/addons-manager.tsx, src/components/admin/master-data/packages-manager.tsx, src/components/admin/package-editor-client.tsx, src/components/admin/jeep-servis.tsx, src/test/currency-input.test.ts
**Verified:** typecheck bersih, lint bersih, test currency-input lolos, dan manual verifikasi bahwa input 150.000 menghasilkan nilai 150000 disimpan ke database.
**Catatan:** Perbaikan ini hanya berlaku untuk branch dev; perlu dilakukan sinkronisasi skema database (Problem 2) sebelum perubahan ini dapat digunakan sepenuhnya karena kolom packages.status masih belum terapkan di beberapa lingkungan.