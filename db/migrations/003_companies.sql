-- Additive migration: existing workspace IDs, tasks and history stay unchanged.
ALTER TABLE tm_workspace ADD COLUMN slug text;
UPDATE tm_workspace SET slug=CASE WHEN id ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$' THEN id ELSE 'company-' || md5(id) END;
ALTER TABLE tm_workspace ALTER COLUMN slug SET NOT NULL;
ALTER TABLE tm_workspace ADD CONSTRAINT tm_workspace_slug UNIQUE(slug);
ALTER TABLE tm_workspace ADD CONSTRAINT tm_workspace_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$');
ALTER TABLE tm_workspace ADD COLUMN owner_user_id text REFERENCES "user"(id);
UPDATE tm_workspace w SET owner_user_id=(SELECT m.user_id FROM tm_membership m WHERE m.workspace_id=w.id AND m.active AND m.role='Admin' ORDER BY m.created_at,m.user_id LIMIT 1);
ALTER TABLE tm_workspace ADD COLUMN logo_url text;
UPDATE tm_workspace SET logo_url='/brand/coliconstruct-logo.png' WHERE id='coliconstruct';
ALTER TABLE tm_workspace ADD COLUMN suspended boolean NOT NULL DEFAULT false;

CREATE TABLE tm_join_request (
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  user_id text NOT NULL REFERENCES "user"(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,user_id)
);
CREATE TABLE tm_invitation (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  email text NOT NULL CHECK (email=lower(email) AND length(email)<=254),
  role text NOT NULL CHECK (role IN ('Admin','Manager','Member')),
  token_hash text NOT NULL UNIQUE,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  FOREIGN KEY(workspace_id,created_by) REFERENCES tm_membership(workspace_id,user_id)
);
CREATE INDEX tm_invitation_company ON tm_invitation(workspace_id,id);
CREATE UNIQUE INDEX tm_invitation_pending ON tm_invitation(workspace_id,email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
CREATE TABLE tm_platform_admin (user_id text PRIMARY KEY REFERENCES "user"(id), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE tm_platform_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text NOT NULL REFERENCES "user"(id),
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE tm_join_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE tm_invitation ENABLE ROW LEVEL SECURITY;
ALTER TABLE tm_platform_admin ENABLE ROW LEVEL SECURITY;
ALTER TABLE tm_platform_audit ENABLE ROW LEVEL SECURITY;
