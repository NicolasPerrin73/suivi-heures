CREATE TABLE IF NOT EXISTS user_period_comparisons (
  user_id BIGINT UNSIGNED NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  payslip_month CHAR(7) NOT NULL DEFAULT '',
  compared_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id, period_start, period_end, payslip_month),
  KEY idx_user_period_comparisons_recent (user_id, compared_at),
  CONSTRAINT fk_user_period_comparisons_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
