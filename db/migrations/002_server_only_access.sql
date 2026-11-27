-- All access uses the trusted Next.js pg connection and Better Auth sessions.
-- Supabase's browser roles must not bypass the application's authorization.
-- No policies: non-owner roles cannot read or mutate these tables through RLS.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'user', 'session', 'account', 'verification', 'rateLimit',
    'tm_workspace', 'tm_membership', 'tm_project', 'tm_task',
    'tm_activity', 'tm_audit', 'tm_migration'
  ] LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    END IF;
  END LOOP;
END $$;
