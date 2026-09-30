import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Deretan lima bintang untuk MENAMPILKAN rating. Bukan input; form ulasan
 * punya tombol bintangnya sendiri karena butuh state dan target sentuh 44px.
 *
 * Nilainya dibulatkan ke bintang penuh terdekat untuk tampilan, tetapi teks
 * aksesibilitasnya menyebut angka aslinya: status tidak boleh disampaikan
 * lewat warna/gambar saja.
 */
export function RatingStars({
  value,
  count,
  className,
}: {
  /** Rata-rata rating 0-5, boleh desimal. */
  value: number;
  /** Jumlah ulasan; kalau diisi, ikut ditulis di sebelah bintang. */
  count?: number;
  className?: string;
}) {
  const bulat = Math.round(value);

  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span
        className="inline-flex items-center gap-0.5"
        role="img"
        aria-label={`Rating ${value} dari 5`}
      >
        {[1, 2, 3, 4, 5].map((bintang) => (
          <Star
            key={bintang}
            aria-hidden="true"
            className={cn(
              "size-4",
              bintang <= bulat
                ? "fill-accent text-accent"
                : "fill-muted text-muted",
            )}
          />
        ))}
      </span>
      <span className="text-meta font-semibold text-foreground">
        {value.toLocaleString("id-ID", { maximumFractionDigits: 1 })}
      </span>
      {typeof count === "number" ? (
        <span className="text-meta text-muted-foreground">
          ({count} ulasan)
        </span>
      ) : null}
    </span>
  );
}
