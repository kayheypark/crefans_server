-- Change the offer and invalidate older checkout quotes; orders already have their own terms and validity.
UPDATE `ai_shop_products`
SET `validity_days` = 90,
    `version` = `version` + 1,
    `updated_at` = UTC_TIMESTAMP(3)
WHERE `kind` = 'pack' AND `deleted_at` IS NULL AND `validity_days` > 90;

-- Keep older application instances from publishing a longer offer during a rolling upgrade.
ALTER TABLE `ai_shop_products`
  ADD CONSTRAINT `ai_shop_pack_validity_max_90`
  CHECK (`kind` <> 'pack' OR `deleted_at` IS NOT NULL OR `validity_days` <= 90);
