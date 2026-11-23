-- 2026-11-24 user decision: an account that signs up again takes over the person's active restriction; this keeps which earlier
-- account it came from (for the console), cleared when an operator lifts or replaces the restriction.
ALTER TABLE `members` ADD COLUMN `suspension_from` VARCHAR(191) NULL;
