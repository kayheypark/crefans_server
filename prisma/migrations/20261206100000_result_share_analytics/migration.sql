ALTER TABLE ai_result_shares ADD COLUMN created_at DATETIME(3) NULL;
CREATE TABLE ai_result_share_events (
  id BIGINT NOT NULL AUTO_INCREMENT,
  code CHAR(32) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  visitor CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY ai_result_share_events_once (code, kind, visitor),
  KEY ai_result_share_events_code_kind_idx (code, kind),
  KEY ai_result_share_events_created_idx (created_at)
);
