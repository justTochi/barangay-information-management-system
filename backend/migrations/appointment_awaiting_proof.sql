-- Appointment proof-awaiting state migration -- RUN ON 2026-10-27.
-- Run manually only after taking a database backup.
-- This file does not change existing appointment rows.

ALTER TABLE tbl_admin_appointments
  MODIFY proof_path VARCHAR(255) NULL,
  MODIFY proof_original_name VARCHAR(255) NULL,
  MODIFY status ENUM('awaiting_proof','pending','approved','rejected')
    NOT NULL DEFAULT 'pending';

-- Verification: confirm nullable proof columns and the new status value.
SHOW CREATE TABLE tbl_admin_appointments;

-- Verification: existing approved seed appointments must retain their values.
SELECT appointment_id, proof_path, proof_original_name, status
FROM tbl_admin_appointments
WHERE status = 'approved';
