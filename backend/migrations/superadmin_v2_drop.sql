-- BIMS Superadmin v2 drop step -- RUN ON 2026-10-27 (manually after Batch 5).
-- Back up the database first.
--
-- Live schema review on 2026-10-27 confirmed tbl_residents.user_id is a
-- non-unique signed INT and no runtime PHP code uses it. Therefore the run
-- order is Batches 1-4, the Batch 5 superadmin seed, then this held drop.
--
-- Run this file ONLY when ALL of the following are true:
--   1. superadmin_v2.sql has run successfully and the backfill is verified:
--        SELECT COUNT(*) FROM tbl_users WHERE resident_id IS NULL;   -- must return 0
--   2. NO code still uses tbl_residents.user_id (grep the project first).
--      In this project copy no PHP file uses it (verified 2026-10-27),
--      but re-verify before running. The remaining references are only in
--      backend/config/schema.sql (docs), SUMMARY.md (docs), the two
--      superadmin_v2*.sql files themselves, and the historical
--      backend/config/migration_step5a_verification_state.sql
--      (that last one must never be re-run after this drop).
--   3. Batch 5 has been run and its verification returned exactly one verified
--      superadmin with an approved appointment, so the new login path
--      (tbl_admin_appointments.login_email) is in use.
--
-- Dropping the column is destructive and cannot be undone without a restore.
-- Run manually only. Never run this file automatically.

ALTER TABLE tbl_residents DROP FOREIGN KEY fk_resident_user;
ALTER TABLE tbl_residents DROP COLUMN user_id;
