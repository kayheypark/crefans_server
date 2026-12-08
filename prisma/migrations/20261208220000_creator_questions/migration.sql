-- 2026-12-08: anonymous creator questions. No asker id or IP is stored.
CREATE TABLE `creator_questions` (
    `id` VARCHAR(36) NOT NULL,
    `creator_id` VARCHAR(191) NOT NULL,
    `body` VARCHAR(300) NOT NULL,
    `answer` TEXT NULL,
    `answered_at` DATETIME(3) NULL,
    `is_deleted` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `creator_questions_creator_id_is_deleted_answered_at_idx`(`creator_id`, `is_deleted`, `answered_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
