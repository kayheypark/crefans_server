-- 2026-11-24 user request: operator-sent AI photo 이용권 for any member. Units are credited to ai_heart_wallets.credits
-- (free reward balance); this table records each grant and its revocation. request_id dedups a repeated console submit.
CREATE TABLE `ai_photo_credit_grants` (
  `id` VARCHAR(191) NOT NULL,
  `member_id` VARCHAR(191) NOT NULL,
  `request_id` VARCHAR(100) NOT NULL,
  `quantity` DOUBLE NOT NULL,
  `revoked_quantity` DOUBLE NOT NULL DEFAULT 0,
  `reason` VARCHAR(200) NOT NULL,
  `member_message` VARCHAR(200) NULL,
  `granted_by` VARCHAR(191) NOT NULL,
  `revoked_at` DATETIME(3) NULL,
  `revoked_by` VARCHAR(191) NULL,
  `revoke_reason` VARCHAR(200) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `ai_photo_credit_grants_request_id_key`(`request_id`),
  INDEX `ai_photo_credit_grants_member_id_created_at_idx`(`member_id`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
