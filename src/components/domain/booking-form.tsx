"use client";

import { CalendarDays, CheckCircle2, Loader2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  MIN_PAX_MESSAGE,
  PaxCalculator,
  PriceSummaryCard,
} from "@/components/domain/booking-calculator";
import {
  AddOnPicker,
  type AddOnOption,
} from "@/components/domain/add-on-picker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Select } from "@/components/ui/select";
import { hitungTotalAddOn } from "@/lib/add-on";
import { lacak } from "@/lib/analytics";
import { TIME_SLOTS } from "@/lib/constants";
import { cn, formatTanggal, normalizePhone } from "@/lib/utils";
import { api } from "@/trpc/client";

export type BookingPackageOption = {
  id: string;
  slug: string;
  name: string;
  pricePerPaxIdr: number;
  minPax: number;
  maxPax: number;
};

export type MeetingPointOption = {
  id: string;
  name: string;
  address: string | null;
};

type Props = {
  packages: BookingPackageOption[];
  meetingPoints: MeetingPointOption[];
  addOns: AddOnOption[];
  initialSlug?: string;
  defaultName: string;
  defaultPhone: string;
};

/** Tanggal lokal sebagai YYYY-MM-DD. toISOString() akan menggeser hari. */
function toDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function BookingForm({
  packages,
  meetingPoints,
  addOns,
  initialSlug,
  defaultName,
  defaultPhone,
}: Props) {
  const router = useRouter();

  const initialPackage =
    packages.find((pkg) => pkg.slug === initialSlug) ?? packages[0];

  const [packageId, setPackageId] = useState(initialPackage?.id ?? "");
  const [meetingPointId, setMeetingPointId] = useState(
    meetingPoints[0]?.id ?? "",
  );
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [dateOpen, setDateOpen] = useState(false);
  const [timeSlot, setTimeSlot] = useState<string>(TIME_SLOTS[0].value);
  const [paxCount, setPaxCount] = useState(initialPackage?.minPax ?? 3);
  const [contactName, setContactName] = useState(defaultName);
  const [contactPhone, setContactPhone] = useState(defaultPhone);
  const [specialRequests, setSpecialRequests] = useState("");
  const [addOnTerpilih, setAddOnTerpilih] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  // Kode promo. Yang disimpan hanya hasil pratinjau; diskon final selalu
  // dihitung ulang server saat pesanan dibuat.
  const [voucherInput, setVoucherInput] = useState("");
  const [voucher, setVoucher] = useState<{
    code: string;
    diskonIdr: number;
  } | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [voucherChecking, setVoucherChecking] = useState(false);
  const utils = api.useUtils();

  const selected = useMemo(
    () => packages.find((pkg) => pkg.id === packageId) ?? initialPackage,
    [packageId, packages, initialPackage],
  );

  const paxValid =
    !!selected && paxCount >= selected.minPax && paxCount <= selected.maxPax;
  const phoneValid = normalizePhone(contactPhone) !== null;
  const nameValid = contactName.trim().length >= 2;
  const dateValid = date !== undefined;

  // Hanya yang dicentang, dalam urutan yang sama dengan daftar pilihannya,
  // supaya rincian biaya tidak berubah urutan setiap kali dicentang.
  const addOnDipilih = useMemo(
    () => addOns.filter((addOn) => addOnTerpilih.has(addOn.id)),
    [addOns, addOnTerpilih],
  );

  // Subtotal pratinjau, rumusnya sama dengan PriceSummaryCard.
  const subtotalPratinjau = selected
    ? selected.pricePerPaxIdr * paxCount + hitungTotalAddOn(addOnDipilih, paxCount)
    : 0;

  const cekVoucher = useCallback(
    async (kode: string) => {
      if (!kode.trim() || !selected) return;
      setVoucherChecking(true);
      setVoucherError(null);
      try {
        const hasil = await utils.booking.validasiVoucher.fetch({
          code: kode,
          subtotalIdr: subtotalPratinjau,
          paxCount,
        });
        if (hasil.valid) {
          setVoucher({ code: hasil.code, diskonIdr: hasil.diskonIdr });
        } else {
          setVoucher(null);
          setVoucherError(hasil.pesan);
        }
      } catch (error) {
        setVoucher(null);
        setVoucherError(
          error instanceof Error ? error.message : "Gagal memeriksa kode promo.",
        );
      } finally {
        setVoucherChecking(false);
      }
    },
    [selected, subtotalPratinjau, paxCount, utils],
  );

  // Diskon bergantung pada subtotal (syarat minimal, diskon persen), jadi
  // pratinjaunya dihitung ulang setiap kali jumlah orang atau add-on
  // berubah selagi ada kode terpasang. Dependensinya kode (string), bukan
  // objek voucher, supaya setVoucher dari cekVoucher tidak memicu loop.
  const kodeTerpasang = voucher?.code ?? null;
  useEffect(() => {
    if (!kodeTerpasang) return;
    void cekVoucher(kodeTerpasang);
  }, [kodeTerpasang, cekVoucher]);

  function toggleAddOn(id: string, dipilih: boolean) {
    setAddOnTerpilih((sebelumnya) => {
      const berikutnya = new Set(sebelumnya);
      if (dipilih) berikutnya.add(id);
      else berikutnya.delete(id);
      return berikutnya;
    });
  }

  const availabilityQuery = api.booking.getAvailability.useQuery(
    { packageId: selected?.id ?? "", daysAhead: 30 },
    { enabled: !!selected },
  );

  // Modifier react-day-picker: tanggal PENUH hanya kalau SEMUA slot habis.
  // Slot pagi yang penuh tidak lagi menutup slot siang di tanggal yang sama.
  const modifiers = useMemo(() => {
    const map = availabilityQuery.data ?? {};
    const fullDates: Date[] = [];
    for (const [dateStr, slots] of Object.entries(map)) {
      const semuaPenuh = Object.values(slots).every((sisa) => sisa <= 0);
      if (semuaPenuh) {
        const [y, m, d] = dateStr.split("-").map(Number);
        if (y && m && d) fullDates.push(new Date(y, m - 1, d));
      }
    }
    return { full: fullDates };
  }, [availabilityQuery.data]);

  // Sisa kursi per slot untuk tanggal yang sedang dipilih; null artinya
  // datanya belum dimuat dan slot ditampilkan tanpa keterangan sisa.
  const sisaSlotTanggalDipilih = useMemo(() => {
    if (!date || !availabilityQuery.data) return null;
    return availabilityQuery.data[toDateString(date)] ?? null;
  }, [date, availabilityQuery.data]);

  const modifiersClassNames = {
    full: "rdp-day-full",
  };

  // Kalau slot yang sedang terpilih ternyata penuh di tanggal yang baru
  // dipilih, pindah otomatis ke slot lain yang masih ada kursinya.
  useEffect(() => {
    if (!sisaSlotTanggalDipilih) return;
    if ((sisaSlotTanggalDipilih[timeSlot] ?? 1) > 0) return;
    const pengganti = TIME_SLOTS.find(
      (slot) => (sisaSlotTanggalDipilih[slot.value] ?? 0) > 0,
    );
    if (pengganti) setTimeSlot(pengganti.value);
  }, [sisaSlotTanggalDipilih, timeSlot]);

  const formValid =
    !!selected && paxValid && phoneValid && nameValid && dateValid && !!meetingPointId;

  const createBooking = api.booking.createBooking.useMutation({
    onSuccess(result) {
      const ticketPath = `/ticket/${result.bookingCode}`;

      // AC-BOOKING-3: pengguna dibawa ke tampilan Snap. Kalau skrip Snap
      // gagal dimuat (pemblokir iklan, jaringan buruk), dialihkan ke
      // halaman pembayaran Midtrans supaya transaksi tetap bisa selesai.
      if (typeof window !== "undefined" && window.snap) {
        lacak("add_payment_info", { item_name: selected?.name });
        window.snap.pay(result.snapToken, {
          onSuccess: () => {
            // Status final tetap milik webhook server; event ini hanya
            // untuk corong analitik, bukan sumber kebenaran pembayaran.
            lacak("purchase", {
              currency: "IDR",
              transaction_id: result.bookingCode,
              item_name: selected?.name,
            });
            router.push(ticketPath);
          },
          onPending: () => router.push(ticketPath),
          onError: () => router.push(ticketPath),
          onClose: () => {
            lacak("pembayaran_batal", { item_name: selected?.name });
            router.push(ticketPath);
          },
        });
        return;
      }

      window.location.href = result.snapRedirectUrl;
    },
    onError(error) {
      setSubmitError(error.message);
    },
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTouched(true);
    setSubmitError(null);

    if (!formValid || !selected || !date) return;

    lacak("begin_checkout", {
      currency: "IDR",
      item_name: selected.name,
      value: selected.pricePerPaxIdr * paxCount,
    });

    createBooking.mutate({
      packageId: selected.id,
      meetingPointId,
      bookingDate: toDateString(date),
      timeSlot,
      paxCount,
      contactName: contactName.trim(),
      contactPhone: contactPhone.trim(),
      specialRequests: specialRequests.trim() || undefined,
      // Hanya id-nya. Jumlahnya ditentukan server dari satuan harga
      // add-on dan jumlah peserta.
      addOns: addOnDipilih.length > 0 ? addOnDipilih.map((a) => a.id) : undefined,
      voucherCode: voucher?.code,
    });
  }

  if (!selected) {
    return (
      <Alert tone="warning" title="Paket belum tersedia">
        Saat ini belum ada paket yang bisa dipesan. Hubungi kami lewat WhatsApp
        untuk menanyakan jadwal terdekat.
      </Alert>
    );
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <form onSubmit={handleSubmit} noValidate className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        <Card className="space-y-5 p-5">
          <h2 className="text-title font-bold">Detail perjalanan</h2>

          <Field id="paket" label="Paket" required>
            <Select
              id="paket"
              value={packageId}
              onChange={(event) => {
                setPackageId(event.target.value);
                const next = packages.find(
                  (pkg) => pkg.id === event.target.value,
                );
                if (next && paxCount < next.minPax) setPaxCount(next.minPax);
              }}
            >
              {packages.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            id="tanggal"
            label="Tanggal berangkat"
            required
            error={touched && !dateValid ? "Pilih tanggal dulu" : undefined}
          >
            <Popover open={dateOpen} onOpenChange={setDateOpen}>
              <PopoverTrigger asChild>
                <button
                  id="tanggal"
                  type="button"
                  /* aria-invalid tidak berlaku untuk role button, jadi
                     status error disampaikan lewat pesan yang ditautkan */
                  aria-describedby={
                    touched && !dateValid ? "tanggal-error" : undefined
                  }
                  className={cn(
                    "flex h-12 w-full items-center gap-3 rounded-[var(--radius-control)] border border-border bg-surface px-4 text-left text-base",
                    touched && !dateValid && "border-destructive",
                    !date && "text-muted-foreground",
                  )}
                >
                  <CalendarDays
                    className="size-5 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {date ? formatTanggal(date) : "Pilih tanggal"}
                </button>
              </PopoverTrigger>
              <PopoverContent>
                <Calendar
                  mode="single"
                  selected={date}
                  onSelect={(value) => {
                    setDate(value);
                    setDateOpen(false);
                  }}
                  disabled={{ before: today }}
                  modifiers={modifiers}
                  modifiersClassNames={modifiersClassNames}
                  startMonth={today}
                />
              </PopoverContent>
            </Popover>
          </Field>

          <fieldset>
            <legend className="mb-2 text-meta font-semibold">
              Jam keberangkatan
              <span className="ml-1 text-destructive" aria-hidden="true">
                *
              </span>
            </legend>
            <div className="grid grid-cols-2 gap-3">
              {TIME_SLOTS.map((slot) => {
                const sisa = sisaSlotTanggalDipilih?.[slot.value];
                const penuh = sisa !== undefined && sisa <= 0;
                return (
                  <label
                    key={slot.value}
                    className={cn(
                      "flex min-h-14 flex-col justify-center rounded-[var(--radius-control)] border px-4 py-2 transition-colors duration-150",
                      penuh
                        ? "cursor-not-allowed border-border bg-muted opacity-60"
                        : timeSlot === slot.value
                          ? "cursor-pointer border-primary bg-primary/5"
                          : "cursor-pointer border-border bg-surface hover:bg-muted",
                    )}
                  >
                    <input
                      type="radio"
                      name="timeSlot"
                      value={slot.value}
                      checked={timeSlot === slot.value}
                      disabled={penuh}
                      onChange={() => setTimeSlot(slot.value)}
                      className="sr-only"
                    />
                    <span className="font-semibold">{slot.label}</span>
                    <span className="text-meta text-muted-foreground">
                      {penuh
                        ? "Penuh di tanggal ini"
                        : sisa !== undefined && sisa > 0
                          ? `${slot.period} - sisa ${sisa} kursi`
                          : slot.period}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <PaxCalculator
            value={paxCount}
            onChange={setPaxCount}
            minPax={selected.minPax}
            maxPax={selected.maxPax}
          />

          <Field id="titik-kumpul" label="Titik kumpul" required>
            <Select
              id="titik-kumpul"
              value={meetingPointId}
              onChange={(event) => setMeetingPointId(event.target.value)}
            >
              {meetingPoints.map((point) => (
                <option key={point.id} value={point.id}>
                  {point.name}
                </option>
              ))}
            </Select>
          </Field>
        </Card>

        <Card className="space-y-5 p-5">
          <h2 className="text-title font-bold">Data pemesan</h2>

          <Field
            id="nama"
            label="Nama lengkap"
            required
            error={
              touched && !nameValid ? "Nama minimal 2 huruf" : undefined
            }
          >
            <Input
              id="nama"
              name="nama"
              autoComplete="name"
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              aria-invalid={touched && !nameValid}
              placeholder="Contoh: Budi Santoso"
            />
          </Field>

          <Field
            id="telepon"
            label="Nomor WhatsApp"
            required
            hint="Tiket QR dan konfirmasi dikirim ke nomor ini."
            error={
              touched && !phoneValid
                ? "Nomor belum benar. Contoh: 0812 3456 7890"
                : undefined
            }
          >
            <Input
              id="telepon"
              name="telepon"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={contactPhone}
              onChange={(event) => setContactPhone(event.target.value)}
              aria-invalid={touched && !phoneValid}
              placeholder="0812 3456 7890"
            />
          </Field>

          <Field
            id="catatan"
            label="Catatan untuk driver"
            hint="Opsional. Misalnya ada anak kecil, lansia, atau permintaan jemput."
          >
            <Textarea
              id="catatan"
              name="catatan"
              value={specialRequests}
              onChange={(event) => setSpecialRequests(event.target.value)}
              maxLength={500}
              placeholder="Bawa anak usia 6 tahun, tolong siapkan kursi depan."
            />
          </Field>

          <AddOnPicker
            addOns={addOns}
            terpilih={addOnTerpilih}
            onToggle={toggleAddOn}
            paxCount={paxCount}
            paxValid={paxValid}
          />
        </Card>
      </div>

      <div className="lg:col-span-2">
        <div className="space-y-4 lg:sticky lg:top-24">
          <PriceSummaryCard
            packageName={selected.name}
            pricePerPax={selected.pricePerPaxIdr}
            paxCount={paxCount}
            valid={paxValid}
            addOns={addOnDipilih}
            diskon={voucher}
          />

          <Card className="p-5">
            <label htmlFor="kode-promo" className="text-meta font-semibold">
              Punya kode promo?
            </label>
            {voucher ? (
              <div className="mt-2 flex items-center justify-between gap-3 rounded-[var(--radius-control)] bg-success-soft px-3 py-2.5">
                <span className="flex items-center gap-2 text-meta font-medium text-success">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    <span className="font-mono font-bold">{voucher.code}</span>{" "}
                    terpasang
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="Lepas kode promo"
                  className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-success hover:bg-success/10"
                  onClick={() => {
                    setVoucher(null);
                    setVoucherInput("");
                    setVoucherError(null);
                  }}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="mt-2 flex gap-2">
                <Input
                  id="kode-promo"
                  value={voucherInput}
                  onChange={(event) =>
                    setVoucherInput(event.target.value.toUpperCase())
                  }
                  placeholder="Contoh: PROMOLIBURAN"
                  className="font-mono"
                  aria-invalid={voucherError !== null}
                  aria-describedby={voucherError ? "kode-promo-error" : undefined}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={voucherChecking || voucherInput.trim().length < 2}
                  onClick={() => void cekVoucher(voucherInput)}
                >
                  {voucherChecking ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Pakai
                </Button>
              </div>
            )}
            {voucherError ? (
              <p
                id="kode-promo-error"
                role="alert"
                className="mt-2 text-meta font-medium text-destructive"
              >
                {voucherError}
              </p>
            ) : null}
          </Card>

          {submitError ? (
            <Alert tone="danger" title="Pesanan belum bisa diproses">
              {submitError}
            </Alert>
          ) : null}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={!formValid || createBooking.isPending}
          >
            {createBooking.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Menyiapkan pembayaran...
              </>
            ) : (
              "Lanjut ke pembayaran"
            )}
          </Button>

          {!paxValid ? (
            <p className="text-center text-meta text-muted-foreground">
              {MIN_PAX_MESSAGE} sebelum bisa lanjut membayar.
            </p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
