-- 2026-12-08 user decision (회원 게시물 가입 유도): the member post whose "회원가입하고 보기" the visitor pressed last before signing up.
ALTER TABLE `member_entry_sources` ADD COLUMN `signup_post_id` VARCHAR(36) NOT NULL DEFAULT '';
CREATE INDEX `member_entry_sources_signup_post_id_idx` ON `member_entry_sources`(`signup_post_id`);
