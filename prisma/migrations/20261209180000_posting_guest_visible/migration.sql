-- 2026-12-09: creator opt-in so signed-out visitors see this post's media without the signup blur.
ALTER TABLE `postings` ADD COLUMN `guest_visible` BOOLEAN NOT NULL DEFAULT false;
