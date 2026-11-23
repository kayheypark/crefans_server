-- 2026-11-24 user decision (탈퇴한 사람 재가입 허용): withdrawn accounts give up email / CI hash / phone hash for a new signup;
-- the original values move to released_* columns (kept for operators and reward-abuse checks, cleared by the console erase).
ALTER TABLE `members` ADD COLUMN `released_email` VARCHAR(191) NULL,
    ADD COLUMN `released_identity_hash` CHAR(64) NULL,
    ADD COLUMN `rejoined_from` VARCHAR(191) NULL;
CREATE INDEX `members_released_email_idx` ON `members`(`released_email`);
CREATE INDEX `members_released_identity_hash_idx` ON `members`(`released_identity_hash`);
CREATE INDEX `members_rejoined_from_idx` ON `members`(`rejoined_from`);
ALTER TABLE `member_phones` ADD COLUMN `released_phone_hash` VARCHAR(64) NULL;
CREATE INDEX `member_phones_released_phone_hash_idx` ON `member_phones`(`released_phone_hash`);

-- Members who withdrew before this release (not erased): same release as service.closeAccount now does.
-- Accounts whose email a console re-invite already released keep that placeholder (the original email was not kept then).
UPDATE `members`
   SET `released_email` = IF(`email` = CONCAT('withdrawn-', `id`, '@deleted.invalid'), `released_email`, `email`),
       `released_identity_hash` = COALESCE(`identity_hash`, `released_identity_hash`),
       `email` = CONCAT('withdrawn-', `id`, '@deleted.invalid'),
       `identity_hash` = NULL
 WHERE `withdrawn_at` IS NOT NULL AND `purged_at` IS NULL
   AND (`email` <> CONCAT('withdrawn-', `id`, '@deleted.invalid') OR `identity_hash` IS NOT NULL);
UPDATE `member_phones` p JOIN `members` m ON m.`id` = p.`member_id`
   SET p.`released_phone_hash` = p.`phone_hash`,
       p.`phone_hash` = SHA2(CONCAT('released-phone:', p.`member_id`), 256)
 WHERE m.`withdrawn_at` IS NOT NULL AND m.`purged_at` IS NULL AND p.`released_phone_hash` IS NULL;
