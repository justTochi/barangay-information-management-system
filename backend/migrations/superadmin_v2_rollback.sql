-- BIMS Superadmin v2 ROLLBACK -- RUN ON 2026-10-27 only if
-- superadmin_v2.sql must be undone. Back up the database first.
--
-- What this can undo: the resident_id / must_change_password columns and
-- their constraints on tbl_users, the role/account_status enum additions,
-- and the two new tables (tbl_admin_appointments, tbl_activity_log).
--
-- What it CANNOT undo (check before running):
--   * Any row created in the new tables after the migration (appointments,
--     activity log rows) is deleted and cannot be recovered.
--   * Any account created after the migration that depends on
--     tbl_users.resident_id (superadmin, new admins) is left without a
--     working link once resident_id is dropped.
--   * The superadmin / disabled enum values are lost if any row
--     still uses them (step 1 below must return 0 rows).
--   * This only rolls back the DATABASE. The PHP code in this project copy
--     already joins on tbl_users.resident_id, so after a rollback the app
--     will not work again until the code is also reverted.
--   * This rollback is only applicable BEFORE superadmin_v2_drop.sql is run.
--     It does NOT restore tbl_residents.user_id or its foreign key after the
--     held drop; restoring that destructive step requires a database backup.

-- 1. Safety check -- MUST return 0 rows before continuing.
SELECT user_id, role, account_status FROM tbl_users
WHERE role = 'superadmin' OR account_status = 'disabled';

-- 2. Remove the new tables (rows created after the migration are lost).
DROP TABLE IF EXISTS tbl_activity_log;
DROP TABLE IF EXISTS tbl_admin_appointments;

-- 3. Remove the named new constraints and columns from tbl_users.
--    Confirm them first with SHOW CREATE TABLE tbl_users. Drop the foreign key
--    before the unique index it uses.
ALTER TABLE tbl_users
  DROP FOREIGN KEY fk_users_resident,
  DROP INDEX uq_users_resident_role,
  DROP COLUMN must_change_password,
  DROP COLUMN resident_id;

-- 4. Restore the original enums -- only safe if step 1 returned 0 rows.
ALTER TABLE tbl_users
  MODIFY role ENUM('resident','admin') NOT NULL DEFAULT 'resident',
  MODIFY account_status ENUM('pending','verified','rejected') NOT NULL DEFAULT 'pending';

-- 5. Final check: tbl_users must look like the original schema.
SHOW CREATE TABLE tbl_users;
