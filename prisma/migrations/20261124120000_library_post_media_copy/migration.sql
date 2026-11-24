ALTER TABLE `media_watermark_jobs`
  ADD COLUMN `post_scope` VARCHAR(191) NOT NULL DEFAULT '',
  DROP INDEX `media_watermark_jobs_source_id_key`,
  ADD UNIQUE INDEX `media_watermark_jobs_source_id_post_scope_key` (`source_id`, `post_scope`);
