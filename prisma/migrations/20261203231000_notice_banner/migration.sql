ALTER TABLE service_documents ADD COLUMN banner_visible BOOLEAN NOT NULL DEFAULT FALSE;
-- Preserve the currently displayed published notice on rollout.
UPDATE service_documents SET banner_visible = TRUE
WHERE kind = 'notice' AND published = TRUE ORDER BY updated_at DESC, id DESC LIMIT 1;
