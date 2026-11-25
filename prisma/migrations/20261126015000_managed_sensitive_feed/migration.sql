INSERT INTO creator_categories (id, name, sort_order, is_active, is_deleted, created_at, updated_at)
SELECT '8c76f720-91c9-4f24-b3e5-63ead93ff1e9', CASE WHEN COUNT(CASE WHEN name = 'NSFW' THEN 1 END) = 0 THEN 'NSFW' ELSE 'NSFW 피드' END,
       COALESCE(MIN(sort_order), 0) - 1, TRUE, FALSE, NOW(3), NOW(3)
FROM creator_categories;
