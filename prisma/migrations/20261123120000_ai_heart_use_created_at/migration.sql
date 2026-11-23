-- 2026-11-23 user decision: reserved heart credits left by an interrupted edit are returned by the worker after an hour.
-- Rows that exist before this migration get the migration time, so any reservation already stuck is returned an hour later.
ALTER TABLE `ai_heart_uses` ADD COLUMN `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD INDEX `ai_heart_uses_status_created_at_idx`(`status`, `created_at`);
