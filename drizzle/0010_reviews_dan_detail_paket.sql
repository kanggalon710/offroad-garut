-- Ulasan pelanggan + detail per paket (itinerary, termasuk/belum termasuk).
--
-- Perbandingan dengan situs pemesanan tur lain (OTA dan operator jeep
-- langsung) menunjukkan dua celah kepercayaan terbesar situs ini: tidak ada
-- ulasan sama sekali, dan rincian rute di-hardcode sama untuk semua paket.
ALTER TABLE `packages` ADD COLUMN `itinerary` JSON;
--> statement-breakpoint
ALTER TABLE `packages` ADD COLUMN `included` JSON;
--> statement-breakpoint
ALTER TABLE `packages` ADD COLUMN `not_included` JSON;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reviews` (
  `id` VARCHAR(36) NOT NULL,
  `booking_id` VARCHAR(36) NOT NULL,
  `user_id` VARCHAR(36) NOT NULL,
  `package_id` VARCHAR(36) NOT NULL,
  -- 1 sampai 5, divalidasi di router.
  `rating` INT NOT NULL,
  `comment` TEXT,
  -- Snapshot nama penulis saat ulasan dibuat, seperti contact_name di
  -- bookings: ulasan tayang tidak boleh berubah saat akun diganti nama.
  `author_name` VARCHAR(255) NOT NULL,
  -- Tampil publik hanya setelah dimoderasi pengelola ('tayang').
  `status` ENUM('menunggu','tayang','ditolak') NOT NULL DEFAULT 'menunggu',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `reviews_id` PRIMARY KEY(`id`),
  CONSTRAINT `reviews_booking_id_fk` FOREIGN KEY (`booking_id`)
    REFERENCES `bookings`(`id`) ON DELETE CASCADE,
  CONSTRAINT `reviews_user_id_fk` FOREIGN KEY (`user_id`)
    REFERENCES `users`(`id`) ON DELETE CASCADE,
  CONSTRAINT `reviews_package_id_fk` FOREIGN KEY (`package_id`)
    REFERENCES `packages`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
-- Satu booking satu ulasan; edit ulang menimpa, bukan menambah.
CREATE UNIQUE INDEX `idx_reviews_booking_unique` ON `reviews` (`booking_id`);
--> statement-breakpoint
CREATE INDEX `idx_reviews_package_status` ON `reviews` (`package_id`, `status`);
--> statement-breakpoint
CREATE INDEX `idx_reviews_user_id` ON `reviews` (`user_id`);
