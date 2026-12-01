CREATE TABLE ai_video_jobs (
 id VARCHAR(80) NOT NULL PRIMARY KEY,
 owner VARCHAR(191) NOT NULL,
 settings_hash CHAR(64) NOT NULL,
 units INT NOT NULL,
 status VARCHAR(16) NOT NULL,
 provider_job VARCHAR(240) NULL,
 result_url VARCHAR(512) NULL,
 next_check DATETIME(3) NOT NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 INDEX ai_video_jobs_status_next_check_idx (status,next_check)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
