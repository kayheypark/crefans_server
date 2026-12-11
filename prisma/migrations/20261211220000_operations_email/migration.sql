ALTER TABLE platform_operational_events
  ADD COLUMN email_due_at DATETIME(3) NULL,
  ADD COLUMN email_sent_at DATETIME(3) NULL,
  ADD COLUMN email_attempts INT NOT NULL DEFAULT 0,
  ADD INDEX operations_email_due_idx (email_due_at);
