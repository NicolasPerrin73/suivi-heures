CREATE TABLE IF NOT EXISTS weekly_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  week_start DATE NOT NULL,
  total_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  validated_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_weekly_entries_user_week (user_id, week_start),
  CONSTRAINT fk_weekly_entries_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS weekly_entry_days (
  weekly_entry_id BIGINT UNSIGNED NOT NULL,
  weekday TINYINT UNSIGNED NOT NULL,
  day_type ENUM('work','rest') NOT NULL,
  start_time TIME NULL,
  break_start TIME NULL,
  break_end TIME NULL,
  end_time TIME NULL,
  worked_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (weekly_entry_id, weekday),
  CONSTRAINT fk_weekly_days_entry FOREIGN KEY (weekly_entry_id) REFERENCES weekly_entries(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
