-- Refuse to guess how a legacy Manager account should be converted.
-- A reviewed conversion must precede this migration if any still exist.
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM tm_membership WHERE role='Manager')
    OR EXISTS(SELECT 1 FROM tm_invitation WHERE role='Manager') THEN
    RAISE EXCEPTION 'Convert legacy Manager memberships and invitations before applying company roles';
  END IF;
END $$;
ALTER TABLE tm_membership DROP CONSTRAINT tm_membership_role_check;
ALTER TABLE tm_membership ADD CONSTRAINT tm_membership_role_check CHECK (role IN ('Admin','Member'));
ALTER TABLE tm_invitation DROP CONSTRAINT tm_invitation_role_check;
ALTER TABLE tm_invitation ADD CONSTRAINT tm_invitation_role_check CHECK (role IN ('Admin','Member'));
