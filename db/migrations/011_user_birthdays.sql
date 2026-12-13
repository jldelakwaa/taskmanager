CREATE TABLE tm_user_profile (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  birthday_month smallint,
  birthday_day smallint,
  share_birthday boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((birthday_month IS NULL AND birthday_day IS NULL) OR
    (birthday_month IS NOT NULL AND birthday_day IS NOT NULL AND birthday_month BETWEEN 1 AND 12 AND birthday_day BETWEEN 1 AND
      CASE birthday_month WHEN 2 THEN 29 WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31 END))
);
ALTER TABLE tm_user_profile ENABLE ROW LEVEL SECURITY;

