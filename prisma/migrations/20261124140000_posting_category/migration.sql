-- 2026-11-24 user decision: every post stores its own category; the feed category filter uses it instead of the author's
-- creator category, so member and guest trial posts show under a category too. Existing posts are all filled with the
-- category named '코스프레' (looked up by name). If no such row exists the subquery yields NULL and posts stay uncategorised
-- (only in '전체') rather than failing the migration.
ALTER TABLE `postings` ADD COLUMN `category_id` VARCHAR(191) NULL;
CREATE INDEX `postings_category_id_idx` ON `postings`(`category_id`);
ALTER TABLE `postings` ADD CONSTRAINT `postings_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `creator_categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE `postings` SET `category_id` = (SELECT `id` FROM `creator_categories` WHERE `name` = '코스프레' LIMIT 1) WHERE `category_id` IS NULL;
