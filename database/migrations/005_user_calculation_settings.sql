CREATE TABLE IF NOT EXISTS user_calculation_settings (
  user_id BIGINT UNSIGNED NOT NULL,
  effective_from DATE NOT NULL,
  settings JSON NOT NULL,
  PRIMARY KEY (user_id, effective_from),
  CONSTRAINT fk_user_calculation_settings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
