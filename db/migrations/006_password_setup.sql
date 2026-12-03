-- Only newly platform-provisioned identities are enrolled. Existing users and
-- credentials are deliberately unchanged. The temporary hash is server-only.
CREATE TABLE tm_password_setup (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  initial_password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE tm_password_setup ENABLE ROW LEVEL SECURITY;
