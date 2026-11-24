CREATE TABLE `member_balance_summary` (
    `member_id` VARCHAR(191) NOT NULL,
    `bean_expiries` JSON NULL,
    `paid_expiries` JSON NULL,
    `reward_remaining` DOUBLE NOT NULL DEFAULT 0,
    `free_day` INT NULL,
    `used_today` DOUBLE NOT NULL DEFAULT 0,
    `reconciled_at` DATETIME(3) NULL,
    PRIMARY KEY (`member_id`),
    INDEX `member_balance_summary_reconciled_at_idx` (`reconciled_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
