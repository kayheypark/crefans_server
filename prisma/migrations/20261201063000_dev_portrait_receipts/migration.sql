CREATE TABLE dev_portrait_receipts (
 token_hash CHAR(64) NOT NULL PRIMARY KEY,
 member_id VARCHAR(191) NOT NULL,
 expires_at DATETIME(3) NOT NULL,
 group_id VARCHAR(191),
 verified_at DATETIME(3),
 INDEX dev_portrait_pending (verified_at, expires_at),
 FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
