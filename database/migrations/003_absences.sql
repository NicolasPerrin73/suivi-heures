CREATE TABLE IF NOT EXISTS user_absences (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  absence_date DATE NOT NULL,
  absence_type ENUM('paid_leave','rtt','sick_leave','work_accident','family_leave','training','other') NOT NULL,
  duration_type ENUM('full_day','half_day','hourly') NOT NULL,
  half_day ENUM('morning','afternoon') NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  comment VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_absences_user_date (user_id, absence_date),
  KEY idx_user_absences_date (user_id, absence_date),
  CONSTRAINT fk_user_absences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
