ALTER TABLE user_period_comparisons
  ADD COLUMN IF NOT EXISTS result JSON NULL;
