ALTER TABLE user_absences
  MODIFY absence_type ENUM('paid_leave','rtt','sick_leave','work_accident','family_leave','training','other','unworked_holiday') NOT NULL;
