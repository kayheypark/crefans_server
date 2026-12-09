-- 2026-12-09: anonymous chat moderation (owner block, public report → admin queue).
ALTER TABLE `creator_chat_aliases` ADD COLUMN `blocked_at` DATETIME(3) NULL;
ALTER TABLE `user_reports` MODIFY `target_type` ENUM('USER', 'POSTING', 'COMMENT', 'CHAT_MESSAGE') NOT NULL;
