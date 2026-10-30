-- Stage 5: preserve removed-admin appointment history.
-- RUN ON 2026-10-28
-- Run the migration statement below once, after confirming SHOW CREATE TABLE
-- does not already include 'removed'.

ALTER TABLE tbl_admin_appointments
  MODIFY status ENUM('awaiting_proof','pending','approved','rejected','removed')
  NOT NULL DEFAULT 'pending';

-- Verification (read-only):
SHOW CREATE TABLE tbl_admin_appointments;

-- Rollback: run ONLY after this read-only check returns 0.
-- SELECT COUNT(*) AS removed_appointments
-- FROM tbl_admin_appointments
-- WHERE status = 'removed';
--
-- If and only if removed_appointments is 0, run:
-- ALTER TABLE tbl_admin_appointments
--   MODIFY status ENUM('awaiting_proof','pending','approved','rejected')
--   NOT NULL DEFAULT 'pending';
