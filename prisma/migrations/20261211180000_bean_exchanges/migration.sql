-- 2026-12-11 user decision: 이벤트 콩 13콩 → 네이버페이 포인트 1,000원, 1인 1회. 운영자가 쿠폰번호를 수기 입력해 지급.
CREATE TABLE `bean_exchanges` (
  `id` VARCHAR(191) NOT NULL,
  `request_key` VARCHAR(191) NOT NULL,
  `member_id` VARCHAR(191) NOT NULL,
  `active_key` VARCHAR(191) NULL,
  `quantity` INTEGER NOT NULL,
  `point_won` INTEGER NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'requested',
  `allocations` JSON NOT NULL,
  `coupon_code` VARCHAR(200) NULL,
  `reject_reason` VARCHAR(500) NULL,
  `admin_id` VARCHAR(191) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `fulfilled_at` DATETIME(3) NULL,
  `rejected_at` DATETIME(3) NULL,
  UNIQUE INDEX `bean_exchanges_request_key_key`(`request_key`),
  UNIQUE INDEX `bean_exchanges_active_key_key`(`active_key`),
  INDEX `bean_exchanges_member_id_created_at_idx`(`member_id`, `created_at`),
  INDEX `bean_exchanges_status_created_at_idx`(`status`, `created_at`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
