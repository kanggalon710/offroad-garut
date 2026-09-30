-- Kode promo/voucher plus snapshot diskonnya di pesanan.
--
-- Diskon dihitung ulang di server saat pesanan dibuat; klien hanya
-- mengirim kodenya. Kolom voucher_code dan discount_idr di bookings adalah
-- snapshot, seperti contact_name: pesanan yang sudah ditagih tidak boleh
-- berubah saat pemilik mengedit vouchernya.
CREATE TABLE IF NOT EXISTS `vouchers` (
  `id` VARCHAR(36) NOT NULL,
  `code` VARCHAR(40) NOT NULL,
  `description` VARCHAR(255),
  `discount_type` ENUM('persen','nominal') NOT NULL DEFAULT 'nominal',
  -- Persen 1-100, atau rupiah untuk tipe nominal.
  `discount_value` INT NOT NULL,
  -- Batas atas diskon untuk tipe persen. NULL berarti tanpa batas.
  `max_discount_idr` INT,
  `min_pax` INT,
  `min_total_idr` INT,
  -- Berapa kali kode boleh dipakai; NULL berarti tidak dibatasi.
  `quota` INT,
  `used_count` INT NOT NULL DEFAULT 0,
  `valid_from` DATE,
  `valid_until` DATE,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` TIMESTAMP NULL,
  CONSTRAINT `vouchers_id` PRIMARY KEY(`id`),
  CONSTRAINT `vouchers_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE INDEX `idx_vouchers_code_active` ON `vouchers` (`code`, `is_active`);
--> statement-breakpoint
ALTER TABLE `bookings` ADD COLUMN `voucher_code` VARCHAR(40);
--> statement-breakpoint
ALTER TABLE `bookings` ADD COLUMN `discount_idr` INT NOT NULL DEFAULT 0;
