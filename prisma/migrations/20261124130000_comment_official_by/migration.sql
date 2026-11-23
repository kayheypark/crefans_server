-- 2026-11-24 user request: operators comment on AI trial (guest) posts as the official crefans account. The column keeps the
-- operator who wrote it (admins.id); public views only show that the comment is official. NULL = ordinary comment.
ALTER TABLE `comments` ADD COLUMN `official_by` VARCHAR(191) NULL;
