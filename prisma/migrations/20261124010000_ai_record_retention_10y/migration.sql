-- 2026-11-23 user decision ("10년 보관으로 하자"): AI request records are kept 10 years from creation instead of 30 days.
-- 1) actor_id (member or guest id) so a member's withdrawal purge can delete that member's records; backfilled from the
--    ai-photo.succeeded/failed audit events that share the request ID (same actor recorded with every request).
ALTER TABLE `ai_photo_failure_details` ADD COLUMN `actor_id` VARCHAR(191) NULL, ADD INDEX `ai_photo_failure_details_actor_id_idx` (`actor_id`);
UPDATE `ai_photo_failure_details` d
  JOIN (SELECT `request_id`, MIN(`actor_id`) AS `actor_id` FROM `platform_audit_logs`
        WHERE `action` IN ('ai-photo.succeeded','ai-photo.failed') AND `request_id` IS NOT NULL AND `actor_id` IS NOT NULL
        GROUP BY `request_id`) a ON a.`request_id` = d.`request_id`
  SET d.`actor_id` = a.`actor_id`;
-- 2) Existing rows were written with expires_at = created + 30 days; move them to created + 10 years (the costume
--    success-rate window derives the creation time from expires_at, so the same rule must hold for old and new rows).
--    Rows already on the 10-year rule (expires_at after 2030) are left alone.
UPDATE `ai_photo_failure_details` SET `expires_at` = DATE_ADD(DATE_SUB(`expires_at`, INTERVAL 30 DAY), INTERVAL 10 YEAR)
  WHERE `expires_at` < '2030-01-01';
