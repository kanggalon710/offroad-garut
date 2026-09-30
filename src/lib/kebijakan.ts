/**
 * Kebijakan pembatalan dan syarat & ketentuan, satu sumber untuk halaman
 * kebijakan, lencana di kartu harga, dan form booking, supaya tidak pernah
 * ada dua versi aturan di layar yang berbeda.
 *
 * CATATAN UNTUK PEMILIK: isi di bawah adalah DRAF yang mengikuti praktik
 * umum operator tur (pembatalan gratis >= 24 jam, pemindahan jadwal satu
 * kali). Angka jam, besaran refund, dan ketentuan cuaca WAJIB dikonfirmasi
 * Pak Asep sebelum rilis ke produksi. Tercatat juga di .ai/TODO.md.
 */

/**
 * Batas jam sebelum keberangkatan untuk batal/pindah jadwal mandiri.
 * Dipakai halaman kebijakan DAN aturan server (booking router), jadi teks
 * yang dibaca tamu dan perilaku tombolnya tidak pernah berbeda.
 */
export const BATAS_JAM_PEMBATALAN = 24;

/** Satu kalimat untuk lencana di kartu harga dan form booking. */
export const PEMBATALAN_RINGKAS = `Gratis pembatalan hingga ${BATAS_JAM_PEMBATALAN} jam sebelum keberangkatan`;

/**
 * Masih boleh dibatalkan/dipindah mandiri: sekarang belum melewati batas
 * jam kebijakan sebelum jam keberangkatan. Dipakai bersama oleh router
 * booking (aturan sebenarnya) dan halaman Pesanan Saya (menampilkan atau
 * menyembunyikan tombolnya), supaya keduanya tidak pernah berbeda.
 */
export function masihDalamBatasUbah(
  bookingDate: string,
  timeSlot: string,
): boolean {
  const keberangkatan = new Date(`${bookingDate}T${timeSlot}`);
  const batas = keberangkatan.getTime() - BATAS_JAM_PEMBATALAN * 3_600_000;
  return Date.now() < batas;
}

export type SeksiKebijakan = {
  judul: string;
  /** Paragraf pembuka opsional sebelum butir-butirnya. */
  pengantar?: string;
  butir: string[];
};

export const kebijakanPembatalan: SeksiKebijakan[] = [
  {
    judul: "Pembatalan oleh pemesan",
    butir: [
      "Pembatalan sampai 24 jam sebelum jam keberangkatan: seluruh pembayaran dikembalikan.",
      "Pembatalan kurang dari 24 jam sebelum keberangkatan: jadwal bisa dipindah satu kali ke tanggal lain tanpa biaya, sesuai ketersediaan.",
      "Tidak hadir di titik kumpul tanpa kabar (no-show): pembayaran tidak dapat dikembalikan.",
    ],
  },
  {
    judul: "Pemindahan jadwal",
    butir: [
      "Pemindahan jadwal gratis satu kali, diajukan paling lambat 24 jam sebelum keberangkatan.",
      "Tanggal pengganti mengikuti ketersediaan armada; hubungi kami lewat WhatsApp untuk memastikan tanggalnya.",
    ],
  },
  {
    judul: "Pembatalan oleh kami",
    pengantar:
      "Keselamatan rombongan selalu didahulukan daripada jadwal.",
    butir: [
      "Kalau trip dibatalkan karena cuaca ekstrem, jalur ditutup, atau kendala armada, kamu bisa memilih pindah jadwal tanpa biaya atau pengembalian dana penuh.",
      "Keputusan kelayakan jalur diambil oleh driver lokal kami pada hari keberangkatan.",
    ],
  },
  {
    judul: "Cara mengajukan pembatalan",
    butir: [
      "Hubungi kami lewat WhatsApp dengan menyebut kode booking di tiketmu.",
      "Pengembalian dana diproses ke metode pembayaran semula dalam 3-7 hari kerja setelah disetujui.",
    ],
  },
];

export const syaratKetentuan: SeksiKebijakan[] = [
  {
    judul: "Pemesanan dan pembayaran",
    butir: [
      "Pemesanan berlaku setelah pembayaran diterima dan tiket dengan kode QR terbit.",
      "Rombongan minimal 3 orang per pemesanan.",
      "Harga yang berlaku adalah harga yang tampil saat pemesanan dibuat.",
      "Anak di bawah 12 tahun wajib didampingi orang dewasa dalam satu Jeep.",
    ],
  },
  {
    judul: "Di hari keberangkatan",
    butir: [
      "Datang ke titik kumpul paling lambat 15 menit sebelum jam keberangkatan.",
      "Tunjukkan kode QR di tiketmu kepada petugas untuk check-in.",
      "Ikuti arahan driver selama di jalur; jalur offroad melewati medan yang tidak bisa diprediksi sepenuhnya.",
      "Peserta dalam kondisi hamil, baru operasi, atau punya gangguan jantung dan tulang belakang sebaiknya berkonsultasi dulu sebelum ikut.",
    ],
  },
  {
    judul: "Tanggung jawab",
    butir: [
      "Seluruh peserta terdaftar dilindungi asuransi perjalanan selama trip berlangsung.",
      "Kerusakan pada Jeep akibat kelalaian peserta yang disengaja menjadi tanggung jawab peserta.",
      "Barang bawaan pribadi menjadi tanggung jawab masing-masing peserta; bawa secukupnya.",
    ],
  },
  {
    judul: "Data pribadi",
    butir: [
      "Nama dan nomor WhatsApp yang kamu isi hanya dipakai untuk keperluan pemesanan dan pengiriman tiket.",
      "Kami tidak membagikan data pemesan ke pihak lain di luar keperluan trip.",
    ],
  },
];
