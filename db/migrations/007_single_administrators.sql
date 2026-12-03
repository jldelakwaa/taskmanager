-- Historical memberships may be retained after an account is removed so actor
-- and task references remain intact. Removed rows never appear in directories.
ALTER TABLE tm_membership ADD COLUMN IF NOT EXISTS removed_at timestamptz;
ALTER TABLE tm_membership ADD CONSTRAINT tm_membership_removed_inactive
  CHECK (removed_at IS NULL OR NOT active);
-- Existing duplicate administrators must be resolved explicitly by an operator.
-- No administrator is silently chosen or demoted by this migration.
CREATE UNIQUE INDEX tm_one_company_admin ON tm_membership(workspace_id)
  WHERE role='Admin' AND removed_at IS NULL;
CREATE UNIQUE INDEX tm_one_platform_admin ON tm_platform_admin((true));
