-- 2026-12-08 첫구매 특가 상품: bonus credits and one purchase per member.
ALTER TABLE `ai_shop_products` ADD COLUMN `bonus_quantity` INTEGER NOT NULL DEFAULT 0, ADD COLUMN `once_per_member` BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE `ai_shop_orders` ADD COLUMN `bonus_quantity` INTEGER NOT NULL DEFAULT 0;
