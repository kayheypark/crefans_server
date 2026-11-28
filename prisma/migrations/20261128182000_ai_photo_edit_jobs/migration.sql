CREATE TABLE `ai_photo_edit_jobs` (
 `id` VARCHAR(36) NOT NULL,
 `owner_id` VARCHAR(191) NOT NULL,
 `status` VARCHAR(16) NOT NULL,
 `result` JSON NULL,
 `error` JSON NULL,
 `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 `expires_at` DATETIME(3) NOT NULL,
 PRIMARY KEY (`id`),
 INDEX `ai_photo_edit_jobs_expires_at_idx` (`expires_at`),
 INDEX `ai_photo_edit_jobs_owner_id_created_at_idx` (`owner_id`, `created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
