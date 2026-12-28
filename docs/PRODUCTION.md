# Taskmanager release and recovery

## Before release

1. Check the linked Vercel project and production domain. Verify the HTTPS sign-in origin, Google callback, auth secret, database connection and CA certificate. Store the sender and Gmail app password as production secrets. Keep local environment files and test artifacts out of uploads.
2. In Supabase, record the latest successful backup time, retention and available restore options. Confirm the recovery point meets the company's acceptable data loss. If needed, make an encrypted, access-controlled logical backup outside the repository with a compatible pg_dump and a TLS-verified direct connection. Include auth data and workspace tables. Inventory uploaded files and provider settings separately.
3. Rehearse recovery in an isolated environment with outbound email and scheduled jobs disabled. Restore a logical archive with pg_restore into an empty test database with the required extensions and roles. Confirm migrations, task and booking counts, company isolation, one platform administrator and one administrator per company. Record elapsed time and the chosen recovery point.
4. Run node scripts/migrate-workspace.mjs to preview migrations. Review pending SQL before applying. Run tests, lint and a production build. Stage with vercel deploy --prod --skip-domain. Check the staged URL, then promote the verified deployment and check the public domain.

## Recovery

For a release regression, use Vercel rollback to the last known good production deployment. Verify anonymous access restrictions and sign-in again. Leave the nullable task series columns in place. Rolling back the app does not restore the database.

For data loss, pause writes, preserve the current database and obtain approval for the recovery point. Validate a separate restored copy before switching traffic. Reconcile changes since the backup, review restored sessions and privileges, and verify task schedules and resource bookings before resuming writes.

See [Supabase backup options](https://supabase.com/docs/guides/platform/backups) and [Vercel rollback](https://vercel.com/docs/cli/rollback).
