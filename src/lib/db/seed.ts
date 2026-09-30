/**
 * Penyemaian data awal.
 * Jalankan dengan: npm run db:seed
 *
 * Aman diulang: setiap penyisipan mengecek ketersediaan data terlebih dahulu.
 */
// Wajib paling atas: memuat .env.local sebelum koneksi database dibuat.
import "./load-env";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

import { env } from "@/env";
import { SLUG_PAKET_DUMMY } from "@/lib/constants";
import { db } from "./index";
import {
  jeeps,
  meetingPoints,
  packageGalleries,
  packages,
  users,
} from "./schema";

/**
 * Kredensial pengelola awal. Bisa ditimpa lewat environment supaya
 * penyemaian di server produksi tidak memakai kata sandi yang
 * tertulis di dalam repositori.
 */
// Tanpa nilai cadangan. Kredensial yang ditulis di sini akan ikut ter-commit
// ke repositori publik, dan pernah terjadi: kata sandi produksi sempat berada
// di baris ini. Kalau variabelnya kosong, seed berhenti dengan pesan jelas.
const ADMIN_EMAIL = env.SEED_ADMIN_EMAIL;
const ADMIN_PASSWORD = env.SEED_ADMIN_PASSWORD;
const ADMIN_NAME = env.SEED_ADMIN_NAME;

const MEETING_POINT_NAME = "Basecamp Cikuray Adventure";

async function seedMeetingPoints() {
  const [existing] = await db
    .select({ id: meetingPoints.id })
    .from(meetingPoints)
    .where(eq(meetingPoints.name, MEETING_POINT_NAME))
    .limit(1);

  if (existing) return existing.id;

  const id = randomUUID();
  await db.insert(meetingPoints).values({
    id,
    name: MEETING_POINT_NAME,
    address:
      "Jl. Raya Cikajang No. 88, Cikajang, Kabupaten Garut, Jawa Barat",
    latitude: "-7.318600",
    longitude: "107.789100",
    isActive: true,
  });

  return id;
}

const packageSeeds = [
  {
    name: "Trek Kebun Teh Cikajang",
    slug: "trek-kebun-teh-cikajang",
    description:
      "Rute paling ramah untuk pemula dan keluarga. Jeep menyusuri jalan tanah di antara hamparan kebun teh Cikajang, berhenti di dua titik foto, lalu turun lewat jalur perkampungan. Cocok untuk yang baru pertama kali naik Jeep terbuka.",
    durationHours: 3,
    pricePerPaxIdr: 150_000,
    minPax: 3,
    maxPax: 24,
    image: "/images/paket-kebun-teh.jpg",
    alt: "Konvoi Jeep melintas di antara barisan kebun teh Cikajang saat sore",
    itinerary: [
      { judul: "Kumpul di basecamp Cikajang", deskripsi: "Briefing singkat, pembagian Jeep, dan helm." },
      { judul: "Trek jalan tanah kebun teh", deskripsi: "Menyusuri hamparan kebun teh dengan dua titik berhenti untuk foto." },
      { judul: "Istirahat di saung petik teh", deskripsi: "Teh panas dan gorengan sambil melihat pemetik teh bekerja." },
      { judul: "Turun lewat jalur perkampungan", deskripsi: "Rute santai kembali ke basecamp." },
    ],
  },
  {
    name: "Sungai dan Curug Orok",
    slug: "sungai-dan-curug-orok",
    description:
      "Jalur basah untuk yang mau merasakan Jeep menyeberangi sungai berbatu. Berhenti cukup lama di Curug Orok untuk berenang dan makan siang. Bawa baju ganti, karena kemungkinan besar kamu akan basah.",
    durationHours: 4,
    pricePerPaxIdr: 200_000,
    minPax: 3,
    maxPax: 20,
    image: "/images/paket-sungai-curug.jpg",
    alt: "Jeep menyeberangi sungai berbatu dengan air terjun di latar belakang",
    itinerary: [
      { judul: "Kumpul di basecamp Cikajang", deskripsi: "Briefing keselamatan jalur basah dan pembagian dry bag." },
      { judul: "Jalur hutan pinus", deskripsi: "Pemanasan di jalan tanah sebelum masuk jalur sungai." },
      { judul: "Menyeberangi sungai berbatu", deskripsi: "Bagian paling seru; siap-siap basah." },
      { judul: "Berenang dan makan siang di Curug Orok", deskripsi: "Sekitar satu jam untuk berenang, makan, dan foto." },
      { judul: "Kembali ke basecamp", deskripsi: "Lewat jalur perkebunan dengan pemandangan lembah." },
    ],
  },
  {
    name: "Sunrise Punggungan Cikuray",
    slug: "sunrise-punggungan-cikuray",
    description:
      "Berangkat pukul 03.00 dari basecamp untuk mengejar matahari terbit di atas lautan awan. Rute paling menantang dan paling dingin, jadi bawa jaket tebal. Termasuk kopi dan pisang goreng di titik pandang.",
    durationHours: 6,
    pricePerPaxIdr: 250_000,
    minPax: 3,
    maxPax: 16,
    image: "/images/paket-sunrise-cikuray.jpg",
    alt: "Jeep parkir di punggungan gunung menghadap lautan awan saat matahari terbit",
    itinerary: [
      { judul: "Kumpul dini hari di basecamp", deskripsi: "Pukul 03.00, cek perlengkapan dan jaket hangat." },
      { judul: "Menanjak dalam gelap", deskripsi: "Jalur menantang menuju punggungan, sekitar 90 menit." },
      { judul: "Matahari terbit di atas lautan awan", deskripsi: "Kopi panas dan pisang goreng di titik pandang." },
      { judul: "Foto di punggungan Cikuray", deskripsi: "Cahaya pagi terbaik untuk foto rombongan." },
      { judul: "Turun dan sarapan", deskripsi: "Kembali ke basecamp dengan sarapan nasi kuning." },
    ],
  },
  {
    name: "Paket Dummy Testing",
    slug: SLUG_PAKET_DUMMY,
    description:
      "Paket dummy untuk keperluan testing. Harga khusus Rp 1.000 supaya alur tiket dan pembayaran Midtrans bisa diuji end-to-end.",
    durationHours: 1,
    pricePerPaxIdr: 1_000,
    minPax: 3,
    maxPax: 5,
    image: "/images/paket-kebun-teh.jpg",
    alt: "Gambar paket dummy testing",
  },
];

async function seedPackages() {
  for (const seed of packageSeeds) {
    const [existing] = await db
      .select({ id: packages.id })
      .from(packages)
      .where(eq(packages.slug, seed.slug))
      .limit(1);

    if (existing) continue;

    const packageId = randomUUID();
    await db.insert(packages).values({
      id: packageId,
      name: seed.name,
      slug: seed.slug,
      description: seed.description,
      durationHours: seed.durationHours,
      pricePerPaxIdr: seed.pricePerPaxIdr,
      minPax: seed.minPax,
      maxPax: seed.maxPax,
      status: "aktif",
      itinerary: "itinerary" in seed ? seed.itinerary : null,
    });

    await db.insert(packageGalleries).values({
      id: randomUUID(),
      packageId,
      imageUrl: seed.image,
      alt: seed.alt,
      isPrimary: true,
      sortOrder: 0,
    });
  }
}

const jeepSeeds = [
  { plateNumber: "D 1234 XYZ", name: "Jeep Willys Hijau", capacity: 4 },
  { plateNumber: "Z 1845 AB", name: "Jeep Willys Krem", capacity: 4 },
  { plateNumber: "Z 2091 CD", name: "Jeep Hardtop Biru", capacity: 6 },
  { plateNumber: "Z 3377 EF", name: "Jeep Hardtop Putih", capacity: 6 },
  { plateNumber: "Z 4512 GH", name: "Jeep Wrangler Hitam", capacity: 4 },
];

async function seedJeeps() {
  for (const seed of jeepSeeds) {
    const [existing] = await db
      .select({ id: jeeps.id })
      .from(jeeps)
      .where(eq(jeeps.plateNumber, seed.plateNumber))
      .limit(1);

    if (existing) continue;

    await db.insert(jeeps).values({
      id: randomUUID(),
      plateNumber: seed.plateNumber,
      name: seed.name,
      capacity: seed.capacity,
    });
  }
}

/**
 * Akun pengelola dibuat lewat API better-auth, bukan INSERT langsung,
 * supaya kata sandinya di-hash dengan algoritma yang sama dengan yang
 * dipakai saat login.
 */
async function seedAdmin() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !ADMIN_NAME) {
    throw new Error(
      "SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, dan SEED_ADMIN_NAME wajib diisi. " +
        "Tidak ada kredensial bawaan supaya tidak ada kata sandi yang ikut ter-commit.",
    );
  }

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, ADMIN_EMAIL))
    .limit(1);

  if (existing) {
    await db
      .update(users)
      .set({ role: "owner", emailVerified: true })
      .where(eq(users.id, existing.id));
    console.log(`Akun pengelola sudah ada, role dipastikan owner.`);
    return;
  }

  const { auth } = await import("@/lib/auth");
  await auth.api.signUpEmail({
    body: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      name: ADMIN_NAME,
    },
  });

  const [phoneTaken] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.phone, "+6281399101355"))
    .limit(1);

  await db
    .update(users)
    .set({
      role: "owner",
      emailVerified: true,
      ...(phoneTaken ? {} : { phone: "+6281399101355" }),
    })
    .where(eq(users.email, ADMIN_EMAIL));

  console.log(`Akun pengelola dibuat: ${ADMIN_EMAIL}`);
}

async function main() {
  console.log("Menyemai data awal...");

  const meetingPointId = await seedMeetingPoints();
  console.log(`Titik kumpul siap (${meetingPointId ?? "sudah ada"}).`);

  await seedPackages();
  console.log(`Paket wisata siap (${packageSeeds.length} paket).`);

  await seedJeeps();
  console.log(`Armada siap (${jeepSeeds.length} unit).`);

  await seedAdmin();

  console.log("Selesai.");
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error("Penyemaian gagal:", error);
  process.exit(1);
});
