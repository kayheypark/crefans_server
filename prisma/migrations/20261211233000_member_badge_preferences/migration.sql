CREATE TABLE member_badge_preferences (
  member_id VARCHAR(191) NOT NULL,
  badge_key VARCHAR(40) NOT NULL,
  visible BOOLEAN NOT NULL,
  PRIMARY KEY (member_id, badge_key)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
