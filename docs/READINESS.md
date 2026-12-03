# Readiness review — 2026-12-02

Latest update: the multi-company foundation and configured-database migration are complete. Migration 006 adds initial password setup for newly provisioned administrators; existing accounts are unchanged. See [MULTI-COMPANY.md](MULTI-COMPANY.md) for current company/platform behavior and verification. The earlier 12-table/database baseline below is retained as pre-migration evidence; current health checks cover 17 tables. The production deployment and intentionally pending email delivery remain separate rollout items.

## Current state

The app uses Better Auth for identity and Supabase PostgreSQL for storage. Connected account requests/approval, role enforcement, projects, tasks, monthly calendar, daily activity reports, conflict protection, and history are implemented.

This change adds overdue/due-today dashboard shortcuts, deadline filters and labels, confirmed task archive/restore, account recovery and email verification pages, a read-only database health command, and GitHub Actions checks.

## Database evidence

Read-only checks against the configured database passed:

- Two independent PostgreSQL connections, with distinct server process IDs.
- Encrypted TLS connections with verified certificates/hostnames.
- All 12 expected auth/workspace tables exist with row-level security enabled and no direct browser policies.
- No invalid indexes or unvalidated constraints; no broken task references or inconsistent completion/schedule fields found.
- Both schema previews show zero pending migrations. Workspace migration checksums match.
- Configured workspace: one active Admin/member, zero projects, zero active tasks. No sample business data was inserted.

`pnpm db:check` repeats the connection/security/integrity checks in read-only transactions. `pnpm auth:check` and `pnpm workspace:check` preview schema changes without applying them.

Better Auth's schema preview warns that `rateLimit.lastRequest` is PostgreSQL `bigint` rather than `number`. A real Better Auth/pg/PostgreSQL integration test confirms the expected bigint column enforces the request limit (the fourth password-reset request receives HTTP 429). No column narrowing or schema change is needed for this warning.

These checks do not prove backup recoverability or simulate hosted competing writes. Validate backups/restore and multi-connection write contention in a separate development database before wider rollout.

## Deployment finding

The production URL recorded in the roadmap, `https://taskmanager-alpha-sable.vercel.app`, was checked anonymously. Home/sign-in load, but `/dashboard` and `/admin` display **Sign-in is being set up**. `/api/workspace/snapshot` returns HTTP 503 with **Workspace configuration is incomplete**. The database is healthy; that deployment is not configured for connected use.

No deployment, live-account creation, or production business write was performed. Verify that this is the intended Vercel project, configure `DATABASE_URL`, `DATABASE_SSL_CA_FILE=supabase/prod-ca-2021.crt` (or inline `DATABASE_SSL_CA`), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` with the actual HTTPS origin, and the same `WORKSPACE_ID`, then redeploy the reviewed source. Do not copy admin seed passwords into Vercel. Verify Google client credentials and the production callback URI independently.

## Email delivery is intentionally pending

The user chose to leave email delivery pending because no sender domain is available. No email was sent and no paid service was activated.

The Resend transport is ready behind `RESEND_API_KEY` and `AUTH_EMAIL_FROM`. Recovery/verification request pages show a setup message until both are configured. Existing users keep their current sign-in access. Automatic account linking stays disabled. Verification never grants company membership.

Reset links expire after 30 minutes. Better Auth validates and consumes them; password reset revokes existing sessions. Verification links expire after one hour and do not automatically sign in. Recovery requests use generic success text, and reset/resend endpoints have database-backed rate limits. Tokens and provider responses are not logged by the transport.

When a domain is available: create a Resend free account, verify the domain's DNS records, set a sender on that domain and the API key in ignored local/deployment configuration, rebuild/redeploy, then verify inbox delivery and the complete request/link/new-password flow with controlled accounts. Resend's shared test sender only delivers to the Resend account's own address.

## Remaining pilot checks

1. Configure and verify the intended deployment; check administrator login and normal-member restrictions.
2. Run an admin/two-member pilot: register → approve → create project → assign/schedule → update → hold/reopen/complete → report → archive/restore.
3. Verify successful/cancelled Google consent and expired sessions on that deployment.
4. Verify backup restore and independent-connection stale-edit/last-admin contention using a separate development database.
5. Configure email delivery only when a sender domain is available; test actual inbox delivery before advertising recovery as operational.

Automated checks: `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm test:database`, `pnpm test:auth`, `pnpm test:workspace`, `pnpm build`, and `pnpm test:workspace-ui`. Browser checks use isolated PostgreSQL and test-only users; they do not verify hosted OAuth or inbox delivery. GitHub Actions uses Chromium; local browser checks default to Microsoft Edge (`PLAYWRIGHT_CHANNEL=chromium` selects Chromium).
