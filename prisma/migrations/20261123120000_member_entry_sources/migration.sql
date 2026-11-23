-- 2026-11-23 user decision (가입 시 첫 유입 utm 저장): the first visit source sent with a signup, one row per member.
-- Only utm_* values (ASCII-validated), the first page path and its time — no referrer URL, query, IP, cookie or user agent.
-- '' means the value was absent. Binary collation keeps 'Cat' and 'cat' apart, as in landing_utm_daily. Purged with the member.
CREATE TABLE `member_entry_sources` (
  `member_id` VARCHAR(191) NOT NULL,
  `utm_source` VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `utm_medium` VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `utm_campaign` VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `utm_content` VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `landing_path` VARCHAR(121) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  `first_seen_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `member_entry_sources_utm_source_utm_campaign_idx`(`utm_source`, `utm_campaign`),
  PRIMARY KEY (`member_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
