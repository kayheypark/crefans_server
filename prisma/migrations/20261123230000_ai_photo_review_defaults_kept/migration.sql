-- 2026-11-23 user decision: the review form starts at 5 stars + 좋아요. true = submitted with both untouched, false = changed,
-- NULL = rows before this column or a client that did not say. Expand only (nullable, no backfill).
ALTER TABLE `ai_photo_reviews` ADD COLUMN `defaults_kept` BOOLEAN NULL;
