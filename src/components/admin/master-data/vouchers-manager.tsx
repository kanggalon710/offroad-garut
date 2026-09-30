"use client";

import { Edit2, Plus, TicketPercent, Trash2 } from "lucide-react";
import { useState } from "react";

import { SectionToolbar } from "@/components/admin/master-data/section-toolbar";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardActions } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { CurrencyInput, Input } from "@/components/ui/input";
import { LoadingState } from "@/components/ui/loading-state";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import type { Voucher, VoucherDiscountType } from "@/lib/db/schema";
import { formatIDR } from "@/lib/utils";
import { api } from "@/trpc/client";

/** Ringkasan nilai voucher untuk kartu daftar, mis. "10% (maks Rp50.000)". */
function labelNilai(voucher: Voucher): string {
  if (voucher.discountType === "persen") {
    const dasar = `${voucher.discountValue}%`;
    return voucher.maxDiscountIdr
      ? `${dasar} (maks ${formatIDR(voucher.maxDiscountIdr)})`
      : dasar;
  }
  return formatIDR(voucher.discountValue);
}

export function VouchersManager() {
  const utils = api.useUtils();
  const query = api.admin.getVouchers.useQuery();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [discountType, setDiscountType] =
    useState<VoucherDiscountType>("nominal");
  const [discountValue, setDiscountValue] = useState(25000);
  const [maxDiscountIdr, setMaxDiscountIdr] = useState<number | null>(null);
  const [minPax, setMinPax] = useState("");
  const [quota, setQuota] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const createMutation = api.admin.createVoucher.useMutation({
    onSuccess: () => {
      void utils.admin.getVouchers.invalidate();
      setDialogOpen(false);
      toast("Kode promo dibuat.");
    },
    onError: (err) => setErrorMsg(err.message),
  });

  const updateMutation = api.admin.updateVoucher.useMutation({
    onSuccess: () => {
      void utils.admin.getVouchers.invalidate();
      setDialogOpen(false);
      toast("Perubahan kode promo tersimpan.");
    },
    onError: (err) => setErrorMsg(err.message),
  });

  const deleteMutation = api.admin.deleteVoucher.useMutation({
    onSuccess: () => {
      void utils.admin.getVouchers.invalidate();
      toast("Kode promo dihapus.");
    },
    onError: (err) => toast(`Gagal menghapus: ${err.message}`, "danger"),
  });

  function resetForm() {
    setEditingId(null);
    setCode("");
    setDescription("");
    setDiscountType("nominal");
    setDiscountValue(25000);
    setMaxDiscountIdr(null);
    setMinPax("");
    setQuota("");
    setValidFrom("");
    setValidUntil("");
    setIsActive(true);
    setErrorMsg(null);
  }

  function isiFormDari(voucher: Voucher) {
    setEditingId(voucher.id);
    setCode(voucher.code);
    setDescription(voucher.description ?? "");
    setDiscountType(voucher.discountType);
    setDiscountValue(voucher.discountValue);
    setMaxDiscountIdr(voucher.maxDiscountIdr);
    setMinPax(voucher.minPax ? String(voucher.minPax) : "");
    setQuota(voucher.quota ? String(voucher.quota) : "");
    setValidFrom(voucher.validFrom ?? "");
    setValidUntil(voucher.validUntil ?? "");
    setIsActive(voucher.isActive);
    setErrorMsg(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const payload = {
      code,
      description: description || undefined,
      discountType,
      discountValue,
      maxDiscountIdr: discountType === "persen" ? maxDiscountIdr : null,
      minPax: minPax ? Number(minPax) : null,
      quota: quota ? Number(quota) : null,
      validFrom: validFrom || null,
      validUntil: validUntil || null,
      isActive,
    };
    if (editingId) {
      updateMutation.mutate({ id: editingId, ...payload });
    } else {
      createMutation.mutate(payload);
    }
  }

  return (
    <div className="space-y-4">
      <SectionToolbar
        title="Kode Promo"
        action={
          <Button
            onClick={() => {
              resetForm();
              setDialogOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            Buat Kode Promo
          </Button>
        }
      />

      {query.isLoading ? (
        <LoadingState label="Memuat kode promo..." />
      ) : query.data?.length === 0 ? (
        <EmptyState
          icon={TicketPercent}
          title="Belum ada kode promo"
          description="Buat kode seperti PROMOLIBURAN untuk kampanye musiman. Pelanggan memasukkannya di form pemesanan dan diskonnya dihitung otomatis."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {query.data?.map((voucher) => (
            <Card key={voucher.id} className="flex flex-col justify-between p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-mono font-bold text-foreground">
                    {voucher.code}
                  </h3>
                  <Badge tone={voucher.isActive ? "forest" : "neutral"}>
                    {voucher.isActive ? "Aktif" : "Non-aktif"}
                  </Badge>
                </div>
                {voucher.description ? (
                  <p className="mt-1 text-meta text-muted-foreground">
                    {voucher.description}
                  </p>
                ) : null}
                <p className="mt-2 text-base font-extrabold text-primary">
                  Potongan {labelNilai(voucher)}
                </p>
                <dl className="mt-2 space-y-1 text-legal text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <dt>Pemakaian</dt>
                    <dd className="tabular">
                      {voucher.usedCount}
                      {voucher.quota ? ` dari ${voucher.quota}` : " kali"}
                    </dd>
                  </div>
                  {voucher.minPax ? (
                    <div className="flex justify-between gap-2">
                      <dt>Minimal peserta</dt>
                      <dd>{voucher.minPax} orang</dd>
                    </div>
                  ) : null}
                  {voucher.validFrom || voucher.validUntil ? (
                    <div className="flex justify-between gap-2">
                      <dt>Berlaku</dt>
                      <dd>
                        {voucher.validFrom ?? "kapan saja"} s.d.{" "}
                        {voucher.validUntil ?? "tanpa batas"}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>

              <CardActions>
                <Button
                  variant="outline"
                  onClick={() => {
                    isiFormDari(voucher);
                    setDialogOpen(true);
                  }}
                >
                  <Edit2 className="size-4" aria-hidden="true" />
                  Edit
                </Button>

                <ConfirmDialog
                  title={`Hapus kode "${voucher.code}"?`}
                  description="Kode ini tidak bisa dipakai lagi. Pesanan lama yang sudah memakainya tidak berubah."
                  confirmLabel="Hapus kode"
                  tone="danger"
                  pending={deleteMutation.isPending}
                  onConfirm={() => deleteMutation.mutate({ id: voucher.id })}
                >
                  <Button
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Hapus
                  </Button>
                </ConfirmDialog>
              </CardActions>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogTitle>
            {editingId ? "Edit Kode Promo" : "Buat Kode Promo"}
          </DialogTitle>
          <DialogDescription>
            Pelanggan memasukkan kode ini di form pemesanan. Diskon dihitung
            di server, jadi aturannya tidak bisa diakali.
          </DialogDescription>
          {errorMsg ? (
            <Alert tone="danger" className="mt-3">
              {errorMsg}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <Field
              id="voucher-code"
              label="Kode"
              required
              hint="Huruf, angka, dan tanda hubung. Otomatis jadi huruf besar."
            >
              <Input
                id="voucher-code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Contoh: PROMOLIBURAN"
                className="font-mono"
                required
              />
            </Field>

            <Field id="voucher-desc" label="Keterangan (Opsional)">
              <Input
                id="voucher-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Promo libur sekolah Juni"
              />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field id="voucher-type" label="Jenis potongan" required>
                <Select
                  id="voucher-type"
                  value={discountType}
                  onChange={(e) =>
                    setDiscountType(e.target.value as VoucherDiscountType)
                  }
                >
                  <option value="nominal">Rupiah (potongan tetap)</option>
                  <option value="persen">Persen dari total</option>
                </Select>
              </Field>

              <Field
                id="voucher-value"
                label={discountType === "persen" ? "Persen (1-100)" : "Potongan (IDR)"}
                required
              >
                {discountType === "persen" ? (
                  <Input
                    id="voucher-value"
                    type="number"
                    min={1}
                    max={100}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(Number(e.target.value))}
                    required
                  />
                ) : (
                  <CurrencyInput
                    id="voucher-value"
                    value={discountValue}
                    onValueChange={setDiscountValue}
                    required
                  />
                )}
              </Field>
            </div>

            {discountType === "persen" ? (
              <Field
                id="voucher-max"
                label="Batas maksimal diskon (IDR, opsional)"
                hint="Kosongkan kalau tanpa batas."
              >
                <CurrencyInput
                  id="voucher-max"
                  value={maxDiscountIdr ?? 0}
                  onValueChange={(nilai) =>
                    setMaxDiscountIdr(nilai > 0 ? nilai : null)
                  }
                />
              </Field>
            ) : null}

            <div className="grid grid-cols-2 gap-4">
              <Field
                id="voucher-minpax"
                label="Min. peserta (opsional)"
              >
                <Input
                  id="voucher-minpax"
                  type="number"
                  min={1}
                  value={minPax}
                  onChange={(e) => setMinPax(e.target.value)}
                  placeholder="Tanpa syarat"
                />
              </Field>

              <Field
                id="voucher-quota"
                label="Kuota pemakaian (opsional)"
              >
                <Input
                  id="voucher-quota"
                  type="number"
                  min={1}
                  value={quota}
                  onChange={(e) => setQuota(e.target.value)}
                  placeholder="Tidak dibatasi"
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field id="voucher-from" label="Berlaku mulai (opsional)">
                <Input
                  id="voucher-from"
                  type="date"
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                />
              </Field>

              <Field id="voucher-until" label="Berlaku sampai (opsional)">
                <Input
                  id="voucher-until"
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                />
              </Field>
            </div>

            <Checkbox
              id="voucher-active"
              label="Kode bisa dipakai"
              hint="Matikan untuk menghentikan promo tanpa menghapus kodenya."
              checked={isActive}
              onCheckedChange={setIsActive}
            />

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                Simpan
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
