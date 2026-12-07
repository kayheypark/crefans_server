-- 2026-12-07 user request: the console trial list reads a summary table refreshed by the worker (admin-ai-trials.ts).
CREATE TABLE `ai_trial_summaries` (
    `id` VARCHAR(64) NOT NULL,
    `started_at` DATETIME(3) NOT NULL,
    `last_activity_at` DATETIME(3) NOT NULL,
    `uploads` INT NOT NULL DEFAULT 0,
    `sample_uploads` INT NOT NULL DEFAULT 0,
    `generated` INT NOT NULL DEFAULT 0,
    `succeeded` INT NOT NULL DEFAULT 0,
    `failed` INT NOT NULL DEFAULT 0,
    `posts` INT NOT NULL DEFAULT 0,
    `claimed` BOOLEAN NOT NULL DEFAULT false,
    `entry` VARCHAR(255) NULL,
    `ip` VARCHAR(45) NULL,
    `refreshed_at` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    INDEX `ai_trial_summaries_started_at_idx` (`started_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
