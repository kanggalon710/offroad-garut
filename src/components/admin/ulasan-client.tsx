"use client";

import { Check, Star, X } from "lucide-react";
import { useState } from "react";

import { AdminPage } from "@/components/admin/admin-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { RatingStars } from "@/components/ui/rating-stars";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import type { BadgeTone } from "@/components/ui/badge";
import type { ReviewStatus } from "@/lib/db/schema";
import { formatTanggal } from "@/lib/utils";
import { api } from "@/trpc/client";

type FilterStatus = "semua" | ReviewStatus;

const FILTER_OPTIONS: SegmentedOption<FilterStatus>[] = [
  { value: "menunggu", label: "Menunggu" },
  { value: "tayang", label: "Tayang" },
  { value: "ditolak", label: "Ditolak" },
  { value: "semua", label: "Semua" },
];

const STATUS_LABEL: Record<ReviewStatus, string> = {
  menunggu: "Menunggu",
  tayang: "Tayang",
  ditolak: "Ditolak",
};

const STATUS_TONE: Record<ReviewStatus, BadgeTone> = {
  menunggu: "warning",
  tayang: "success",
  ditolak: "neutral",
};

/**
 * Antrean moderasi ulasan. Ulasan baru dan hasil edit selalu masuk
 * "menunggu" dulu; hanya yang ditandai "tayang" yang tampil di publik
 * dan ikut dihitung AggregateRating.
 */
export function UlasanAdminClient() {
  const { toast } = useToast();
  const utils = api.useUtils();
  const [filter, setFilter] = useState<FilterStatus>("menunggu");

  const { data, isLoading } = api.review.daftarAdmin.useQuery(
    filter === "semua" ? {} : { status: filter },
  );

  const moderasi = api.review.moderasi.useMutation({
    onSuccess: (_, variabel) => {
      toast(
        variabel.status === "tayang"
          ? "Ulasan ditayangkan."
          : "Ulasan tidak ditayangkan.",
      );
      void utils.review.daftarAdmin.invalidate();
    },
    onError: (error) => toast(`Gagal memoderasi: ${error.message}`, "danger"),
  });

  return (
    <AdminPage
      title="Ulasan pelanggan"
      description="Ulasan tamu tampil di halaman paket hanya setelah kamu tayangkan. Ulasan yang diedit penulisnya kembali masuk antrean ini."
    >
      <SegmentedControl
        label="Saring berdasarkan status"
        options={FILTER_OPTIONS}
        value={filter}
        onChange={setFilter}
      />

      {isLoading ? (
        <LoadingState label="Memuat ulasan..." />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={Star}
          title="Tidak ada ulasan di saringan ini"
          description="Ulasan baru muncul setelah tamu yang tripnya selesai menulisnya lewat halaman Pesanan Saya."
        />
      ) : (
        <ul className="space-y-4">
          {data.map(({ review, packageName, bookingCode }) => (
            <li key={review.id}>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{review.authorName}</p>
                    <p className="mt-0.5 text-legal text-muted-foreground">
                      {packageName} &middot;{" "}
                      <span className="font-mono">{bookingCode}</span> &middot;{" "}
                      {formatTanggal(review.createdAt)}
                    </p>
                  </div>
                  <span className="flex items-center gap-2">
                    <RatingStars value={review.rating} />
                    <Badge tone={STATUS_TONE[review.status]}>
                      {STATUS_LABEL[review.status]}
                    </Badge>
                  </span>
                </div>

                {review.comment ? (
                  <p className="mt-3 text-meta leading-relaxed text-muted-foreground">
                    {review.comment}
                  </p>
                ) : (
                  <p className="mt-3 text-meta italic text-muted-foreground">
                    Tanpa komentar, hanya bintang.
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {review.status !== "tayang" ? (
                    <Button
                      size="sm"
                      className="min-h-11"
                      disabled={moderasi.isPending}
                      onClick={() =>
                        moderasi.mutate({ id: review.id, status: "tayang" })
                      }
                    >
                      <Check className="size-4" aria-hidden="true" />
                      Tayangkan
                    </Button>
                  ) : null}
                  {review.status !== "ditolak" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11"
                      disabled={moderasi.isPending}
                      onClick={() =>
                        moderasi.mutate({ id: review.id, status: "ditolak" })
                      }
                    >
                      <X className="size-4" aria-hidden="true" />
                      Jangan tayangkan
                    </Button>
                  ) : null}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
