"use client";

import { Loader2, Star } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { api } from "@/trpc/client";

/**
 * Dialog tulis/ubah ulasan untuk satu booking yang tripnya sudah selesai.
 * Kelayakannya dicek ulang di server (review.simpan); tombol ini hanya
 * muncul untuk booking yang masuk daftar `review.milikSaya`.
 */
export function UlasanForm({
  bookingId,
  packageName,
  ulasanAwal,
}: {
  bookingId: string;
  packageName: string;
  ulasanAwal?: { rating: number; comment: string | null };
}) {
  const { toast } = useToast();
  const utils = api.useUtils();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(ulasanAwal?.rating ?? 0);
  const [comment, setComment] = useState(ulasanAwal?.comment ?? "");

  const simpan = api.review.simpan.useMutation({
    onSuccess: () => {
      toast(
        "Terima kasih! Ulasanmu tampil setelah dicek pengelola.",
      );
      void utils.review.milikSaya.invalidate();
      setOpen(false);
    },
    onError: (error) => toast(`Gagal menyimpan ulasan: ${error.message}`, "danger"),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="min-h-11">
          <Star className="size-4" aria-hidden="true" />
          {ulasanAwal ? "Ubah ulasan" : "Tulis ulasan"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>
          {ulasanAwal ? "Ubah ulasan" : "Bagaimana trip-mu?"}
        </DialogTitle>
        <DialogDescription>
          Ceritakan pengalamanmu ikut {packageName}. Ulasan tampil di situs
          setelah dicek pengelola.
        </DialogDescription>

        <form
          className="mt-5 space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (rating === 0) {
              toast("Pilih dulu jumlah bintangnya.", "danger");
              return;
            }
            simpan.mutate({
              bookingId,
              rating,
              comment: comment.trim() || undefined,
            });
          }}
        >
          <fieldset>
            <legend className="text-meta font-semibold">Rating</legend>
            <div className="mt-2 flex gap-1">
              {[1, 2, 3, 4, 5].map((nilai) => (
                <button
                  key={nilai}
                  type="button"
                  aria-label={`Beri ${nilai} bintang`}
                  aria-pressed={rating >= nilai}
                  onClick={() => setRating(nilai)}
                  /* size-11 = 44px, target sentuh minimum */
                  className="flex size-11 items-center justify-center rounded-[var(--radius-control)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Star
                    aria-hidden="true"
                    className={cn(
                      "size-7",
                      rating >= nilai
                        ? "fill-accent text-accent"
                        : "fill-muted text-muted-foreground/40",
                    )}
                  />
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label htmlFor={`komentar-${bookingId}`} className="text-meta font-semibold">
              Cerita singkat (opsional)
            </label>
            <Textarea
              id={`komentar-${bookingId}`}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={1000}
              rows={4}
              className="mt-2"
              placeholder="Jalurnya seru, drivernya sabar jelasin spot foto..."
            />
          </div>

          <Button type="submit" className="w-full" disabled={simpan.isPending}>
            {simpan.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : null}
            Kirim ulasan
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
