"use client";

import { CalendarClock, Loader2, XCircle } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { TIME_SLOTS } from "@/lib/constants";
import { BATAS_JAM_PEMBATALAN, masihDalamBatasUbah } from "@/lib/kebijakan";
import { cn } from "@/lib/utils";
import { api } from "@/trpc/client";

export type PesananUntukDiubah = {
  id: string;
  packageId: string;
  status: string;
  /** "YYYY-MM-DD" */
  bookingDate: string;
  /** "07:00:00" */
  timeSlot: string;
  paxCount: number;
};

/** Tanggal hari ini sebagai YYYY-MM-DD lokal, untuk atribut min input date. */
function hariIniLokal(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const t = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${t}`;
}

/**
 * Tombol batalkan dan pindah jadwal mandiri di kartu Pesanan Saya.
 * Kelayakannya dihitung dengan aturan yang sama dengan server
 * (masihDalamBatasUbah); server tetap memeriksa ulang saat tombolnya
 * ditekan, jadi jam peramban yang salah tidak bisa mengakali kebijakan.
 */
export function UbahPesanan({ pesanan }: { pesanan: PesananUntukDiubah }) {
  const { toast } = useToast();
  const utils = api.useUtils();
  const [dialogJadwal, setDialogJadwal] = useState(false);
  const [tanggalBaru, setTanggalBaru] = useState("");
  const [slotBaru, setSlotBaru] = useState<string>(TIME_SLOTS[0].value);

  const belumBayar =
    pesanan.status === "pending" || pesanan.status === "awaiting_payment";
  const sudahBayar =
    pesanan.status === "paid" || pesanan.status === "confirmed";
  const dalamBatas = masihDalamBatasUbah(
    pesanan.bookingDate,
    pesanan.timeSlot,
  );
  const bolehUbah = belumBayar || (sudahBayar && dalamBatas);

  const availabilityQuery = api.booking.getAvailability.useQuery(
    { packageId: pesanan.packageId, daysAhead: 30 },
    { enabled: dialogJadwal },
  );

  const sisaSlotBaru = useMemo(() => {
    if (!tanggalBaru || !availabilityQuery.data) return null;
    return availabilityQuery.data[tanggalBaru] ?? null;
  }, [tanggalBaru, availabilityQuery.data]);

  const batalkan = api.booking.batalkanPesananSaya.useMutation({
    onSuccess: (hasil) => {
      toast(
        hasil.perluRefund
          ? "Pesanan dibatalkan. Kami akan menghubungimu lewat WhatsApp untuk proses pengembalian dana."
          : "Pesanan dibatalkan.",
      );
      void utils.user.getOrders.invalidate();
    },
    onError: (error) => toast(`Gagal membatalkan: ${error.message}`, "danger"),
  });

  const jadwalUlang = api.booking.jadwalUlangPesananSaya.useMutation({
    onSuccess: () => {
      toast("Jadwal dipindah. Tiketmu otomatis mengikuti tanggal baru.");
      setDialogJadwal(false);
      void utils.user.getOrders.invalidate();
    },
    onError: (error) =>
      toast(`Gagal memindah jadwal: ${error.message}`, "danger"),
  });

  if (!bolehUbah) {
    // Pesanan berbayar yang sudah lewat batas: jelaskan jalur WhatsApp
    // alih-alih diam-diam menyembunyikan tombolnya.
    if (sudahBayar && !dalamBatas) {
      return (
        <p className="mt-2 text-legal text-muted-foreground">
          Kurang dari {BATAS_JAM_PEMBATALAN} jam menuju keberangkatan. Untuk
          perubahan, hubungi kami lewat WhatsApp.
        </p>
      );
    }
    return null;
  }

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <Dialog open={dialogJadwal} onOpenChange={setDialogJadwal}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" className="min-h-11">
            <CalendarClock className="size-4" aria-hidden="true" />
            Pindah jadwal
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Pindah jadwal</DialogTitle>
          <DialogDescription>
            Gratis satu kali sampai {BATAS_JAM_PEMBATALAN} jam sebelum
            keberangkatan. Tanggal pengganti mengikuti ketersediaan armada.
          </DialogDescription>

          <form
            className="mt-5 space-y-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!tanggalBaru) {
                toast("Pilih dulu tanggal penggantinya.", "danger");
                return;
              }
              jadwalUlang.mutate({
                bookingId: pesanan.id,
                bookingDate: tanggalBaru,
                timeSlot: slotBaru,
              });
            }}
          >
            <Field id={`tanggal-baru-${pesanan.id}`} label="Tanggal pengganti" required>
              <Input
                id={`tanggal-baru-${pesanan.id}`}
                type="date"
                min={hariIniLokal()}
                value={tanggalBaru}
                onChange={(event) => setTanggalBaru(event.target.value)}
                required
              />
            </Field>

            <fieldset>
              <legend className="mb-2 text-meta font-semibold">
                Jam keberangkatan
              </legend>
              <div className="grid grid-cols-2 gap-3">
                {TIME_SLOTS.map((slot) => {
                  const sisa = sisaSlotBaru?.[slot.value];
                  const penuh =
                    sisa !== undefined && sisa < pesanan.paxCount;
                  return (
                    <label
                      key={slot.value}
                      className={cn(
                        "flex min-h-14 flex-col justify-center rounded-[var(--radius-control)] border px-4 py-2 transition-colors duration-150",
                        penuh
                          ? "cursor-not-allowed border-border bg-muted opacity-60"
                          : slotBaru === slot.value
                            ? "cursor-pointer border-primary bg-primary/5"
                            : "cursor-pointer border-border bg-surface hover:bg-muted",
                      )}
                    >
                      <input
                        type="radio"
                        name={`slot-baru-${pesanan.id}`}
                        value={slot.value}
                        checked={slotBaru === slot.value}
                        disabled={penuh}
                        onChange={() => setSlotBaru(slot.value)}
                        className="sr-only"
                      />
                      <span className="font-semibold">{slot.label}</span>
                      <span className="text-meta text-muted-foreground">
                        {penuh
                          ? "Kursi tidak cukup"
                          : sisa !== undefined
                            ? `Sisa ${sisa} kursi`
                            : slot.period}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <Button
              type="submit"
              className="w-full"
              disabled={jadwalUlang.isPending}
            >
              {jadwalUlang.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : null}
              Pindahkan jadwal
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        title="Batalkan pesanan ini?"
        description={
          sudahBayar
            ? "Pembayaranmu dikembalikan penuh sesuai kebijakan pembatalan. Kami memprosesnya lewat WhatsApp dalam 3-7 hari kerja."
            : "Pesanan yang belum dibayar langsung dibatalkan tanpa biaya."
        }
        confirmLabel="Ya, batalkan"
        tone="danger"
        pending={batalkan.isPending}
        onConfirm={() => batalkan.mutate({ bookingId: pesanan.id })}
      >
        <Button
          variant="ghost"
          size="sm"
          className="min-h-11 text-destructive hover:bg-destructive/10"
        >
          <XCircle className="size-4" aria-hidden="true" />
          Batalkan
        </Button>
      </ConfirmDialog>
    </div>
  );
}
