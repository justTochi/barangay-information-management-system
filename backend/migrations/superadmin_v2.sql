-- BIMS Superadmin v2 migration -- RUN ON 2026-10-27 (manually in phpMyAdmin)
-- Back up the database first. Run one batch at a time and verify it before continuing.
-- Do not run superadmin_v2_drop.sql until its separate preconditions are met.

-- ============================================================================
-- BATCH 1 OF 5: Add and backfill tbl_users.resident_id
-- ============================================================================
ALTER TABLE tbl_users ADD resident_id INT NULL;

UPDATE tbl_users u
JOIN tbl_residents r ON r.user_id = u.user_id
SET u.resident_id = r.resident_id;

-- Verification query: must return 0 before Batch 2.
SELECT COUNT(*) AS null_resident_ids
FROM tbl_users
WHERE resident_id IS NULL;

-- ============================================================================
-- BATCH 2 OF 5: Enforce the tbl_users relationship and status values
-- ============================================================================
ALTER TABLE tbl_users
  MODIFY resident_id INT NOT NULL,
  ADD CONSTRAINT fk_users_resident FOREIGN KEY (resident_id) REFERENCES tbl_residents(resident_id),
  ADD CONSTRAINT uq_users_resident_role UNIQUE (resident_id, role),
  ADD must_change_password TINYINT NOT NULL DEFAULT 0;

-- Keep verified as the active/login-enabled state. Do not add an active enum value.
ALTER TABLE tbl_users
  MODIFY role ENUM('resident','admin','superadmin') NOT NULL DEFAULT 'resident',
  MODIFY account_status ENUM('pending','verified','rejected','disabled') NOT NULL DEFAULT 'pending';

-- Verification query: must show fk_users_resident, uq_users_resident_role,
-- must_change_password, superadmin, and disabled; verified remains the enabled status.
SHOW CREATE TABLE tbl_users;

-- ============================================================================
-- BATCH 3 OF 5: Create tbl_admin_appointments
-- ============================================================================
CREATE TABLE tbl_admin_appointments (
  appointment_id INT NOT NULL AUTO_INCREMENT,
  resident_id INT NOT NULL,
  admin_user_id INT NOT NULL,
  login_email VARCHAR(191) NOT NULL,
  position VARCHAR(100) NOT NULL,
  proof_path VARCHAR(255) NOT NULL,
  proof_original_name VARCHAR(255) NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  remarks TEXT NULL,
  submitted_by INT NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (appointment_id),
  UNIQUE KEY uq_login_email (login_email),
  KEY fk_appt_resident (resident_id),
  KEY fk_appt_admin (admin_user_id),
  CONSTRAINT fk_appt_resident FOREIGN KEY (resident_id) REFERENCES tbl_residents(resident_id),
  CONSTRAINT fk_appt_admin FOREIGN KEY (admin_user_id) REFERENCES tbl_users(user_id),
  CONSTRAINT fk_appt_submitted_by FOREIGN KEY (submitted_by) REFERENCES tbl_users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_appt_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES tbl_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Verification query: must return one row named tbl_admin_appointments.
SHOW TABLES LIKE 'tbl_admin_appointments';

-- ============================================================================
-- BATCH 4 OF 5: Create tbl_activity_log and appointments for existing admins
-- ============================================================================
CREATE TABLE tbl_activity_log (
  log_id INT NOT NULL AUTO_INCREMENT,
  user_id INT NULL,
  action VARCHAR(50) NOT NULL,
  target VARCHAR(100) NULL,
  remarks TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id),
  KEY fk_log_user (user_id),
  CONSTRAINT fk_log_user FOREIGN KEY (user_id) REFERENCES tbl_users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed an approved appointment for each existing admin. Existing admins keep
-- their current must_change_password value; this migration does not reset it.
INSERT INTO tbl_admin_appointments
  (resident_id, admin_user_id, login_email, position, proof_path, proof_original_name, status, submitted_by, reviewed_by, reviewed_at)
SELECT r.resident_id, u.user_id,
  CONCAT(LOWER(REGEXP_REPLACE(r.first_name,'[^A-Za-z0-9]','')),
         LOWER(REGEXP_REPLACE(r.last_name,'[^A-Za-z0-9]','')),
         COALESCE(YEAR(r.residing_since), YEAR(r.created_at)),
         '@bonifacio.official.ph'),
  'Barangay Secretary', 'seed', 'seed', 'approved', u.user_id, u.user_id, NOW()
FROM tbl_users u
JOIN tbl_residents r ON r.user_id = u.user_id
WHERE u.role = 'admin';

-- Verification query: must return 0 rows (every existing admin has an appointment).
SELECT u.user_id
FROM tbl_users u
LEFT JOIN tbl_admin_appointments a ON a.admin_user_id = u.user_id
WHERE u.role = 'admin'
GROUP BY u.user_id
HAVING COUNT(a.appointment_id) = 0;

-- Verification query: the current existing admin must return
-- barangaysecretary2026@bonifacio.official.ph.
SELECT login_email
FROM tbl_admin_appointments;

-- ============================================================================
-- BATCH 5 OF 5: Superadmin seed template (replace every placeholder first)
-- ============================================================================
-- tbl_residents.user_id is still NOT NULL until superadmin_v2_drop.sql runs.
-- Use an existing user ID temporarily, then replace it with the new superadmin
-- user ID before committing. <TEMPORARY_EXISTING_USER_ID> must already exist.
/*
START TRANSACTION;

INSERT INTO tbl_residents
  (user_id, first_name, middle_name, last_name, suffix, birth_date, birth_place, gender, civil_status, email, phone_number, address, resident_type, residing_since)
VALUES
  (<TEMPORARY_EXISTING_USER_ID>, '<FIRST_NAME>', '<MIDDLE_NAME>', '<LAST_NAME>', '<SUFFIX>', '<BIRTH_DATE>', '<BIRTH_PLACE>', '<GENDER>', '<CIVIL_STATUS>', '<EMAIL>', '<PHONE>', '<ADDRESS>', '<RESIDENT_TYPE>', '<RESIDING_SINCE>');
SET @superadmin_resident_id = LAST_INSERT_ID();

INSERT INTO tbl_users (resident_id, password, role, account_status, must_change_password)
VALUES (@superadmin_resident_id, '<BCRYPT_HASH>', 'superadmin', 'verified', 0);
SET @superadmin_user_id = LAST_INSERT_ID();

UPDATE tbl_residents
SET user_id = @superadmin_user_id
WHERE resident_id = @superadmin_resident_id;

INSERT INTO tbl_admin_appointments
  (resident_id, admin_user_id, login_email, position, proof_path, proof_original_name, status, submitted_by, reviewed_by, reviewed_at)
VALUES
  (@superadmin_resident_id, @superadmin_user_id, '<SUPERADMIN_LOGIN_EMAIL>', 'Superadmin', 'seed', 'seed', 'approved', @superadmin_user_id, @superadmin_user_id, NOW());

COMMIT;
*/

-- Verification query after running the completed template: must return exactly
-- one row with role superadmin, account_status verified, and status approved.
SELECT u.user_id, u.resident_id, u.role, u.account_status, a.status AS appointment_status
FROM tbl_users u
JOIN tbl_admin_appointments a ON a.admin_user_id = u.user_id
WHERE u.role = 'superadmin';
