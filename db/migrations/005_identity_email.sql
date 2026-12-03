-- One identity per email across all companies. Never merge or rewrite accounts.
-- Existing case-only duplicates must be reviewed before this index can apply.
CREATE UNIQUE INDEX tm_user_email_normalized ON "user" (lower(email));
