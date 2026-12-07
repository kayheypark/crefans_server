-- 2026-12-07 user decision: reward credits expire 90 days after grant. Existing balances become one legacy lot granted now
-- (their expiry is AI_REWARD_EXPIRY_START + 90 days, see ai-reward-lots.ts).
CREATE TABLE ai_reward_lots (
  id VARCHAR(36) NOT NULL,
  member_id VARCHAR(191) NOT NULL,
  source VARCHAR(16) NOT NULL,
  granted DOUBLE NOT NULL,
  remaining DOUBLE NOT NULL,
  granted_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ai_reward_lots_member_id_granted_at_idx (member_id, granted_at),
  KEY ai_reward_lots_granted_at_idx (granted_at)
);
CREATE TABLE ai_reward_lot_uses (
  use_id VARCHAR(191) NOT NULL,
  lot_id VARCHAR(36) NOT NULL,
  amount DOUBLE NOT NULL,
  PRIMARY KEY (use_id, lot_id)
);
INSERT INTO ai_reward_lots (id, member_id, source, granted, remaining, granted_at)
SELECT UUID(), user_id, 'legacy', credits, credits, CURRENT_TIMESTAMP(3) FROM ai_heart_wallets WHERE credits > 0;
