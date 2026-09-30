import { Card } from "@/components/ui/card";
import { RatingStars } from "@/components/ui/rating-stars";
import { formatTanggal } from "@/lib/utils";

export type UlasanTayang = {
  id: string;
  rating: number;
  comment: string | null;
  authorName: string;
  createdAt: Date;
};

/**
 * Daftar ulasan tayang di halaman detail paket. Server component: isinya
 * konten publik yang harus ikut terindeks, bukan hasil query client.
 *
 * Tidak dirender sama sekali kalau belum ada ulasan: seksi "Belum ada
 * ulasan" pada situs yang baru berjalan justru menonjolkan sepinya.
 */
export function UlasanPaket({
  daftar,
  rataRata,
  jumlah,
}: {
  daftar: UlasanTayang[];
  rataRata: number;
  jumlah: number;
}) {
  if (jumlah === 0) return null;

  return (
    <section id="ulasan" aria-labelledby="judul-ulasan">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="judul-ulasan" className="text-title font-bold">
          Kata mereka yang sudah ikut
        </h2>
        <RatingStars value={rataRata} count={jumlah} />
      </div>

      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {daftar.map((ulasan) => (
          <li key={ulasan.id}>
            <Card className="h-full p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold">{ulasan.authorName}</p>
                <RatingStars value={ulasan.rating} />
              </div>
              <p className="mt-1 text-legal text-muted-foreground">
                Ditulis {formatTanggal(ulasan.createdAt)}
              </p>
              {ulasan.comment ? (
                <p className="mt-3 text-meta leading-relaxed text-muted-foreground">
                  {ulasan.comment}
                </p>
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
