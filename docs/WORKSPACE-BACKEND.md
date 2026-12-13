# Shared workspace backend

Implemented 2026-10-29. Authenticated dashboard, task views, calendar, planned daily reports, team, preferences, and administration now use the shared PostgreSQL APIs. Public `/preview` remains browser-local and isolated. No demo records are imported into PostgreSQL, and missing configuration/schema never silently loads sample company records.

Updated 2026-12-02: runtime access now supports multiple companies, scoped requests/invitations, company ownership and separate platform administration. See [MULTI-COMPANY.md](MULTI-COMPANY.md) for the new endpoints and migration evidence.

## Development setup

Use a dedicated development Supabase database in local `DATABASE_URL`, preferably the IPv4-compatible session pooler on port 5432. Set `DATABASE_SSL_CA_FILE=supabase/prod-ca-2021.crt` for verified TLS, or supply PEM text through `DATABASE_SSL_CA`. Better Auth's tables must exist before the application migration because memberships reference auth user IDs. See the README for setup and deployment variables.

```powershell
pnpm auth:check
pnpm auth:migrate
pnpm workspace:check
pnpm workspace:migrate
```

`workspace:check` reports pending SQL without creating tables. `workspace:migrate` applies the versioned files under `db/migrations/`, records checksums in `tm_migration`, and uses a transaction/advisory lock. Repeating it does not reapply a file. Never edit an applied migration; add another numbered SQL file. SQL line endings are normalized before checksumming for Windows/Linux consistency. Migrations are not run automatically during startup or builds.

An initial workspace needs a real auth user, but no account/email is required to develop or run automated tests. When an administrator has registered, set these server-only variables locally:

```dotenv
WORKSPACE_ID=coliconstruct
WORKSPACE_ADMIN_USER_ID=existing-better-auth-user-id
```

Then run `pnpm workspace:init`. This trusted CLI creates the empty workspace and its initial Admin membership. It does not create auth accounts, sample projects, or tasks. Repeating it preserves an existing membership's role and active state. The CLI can deliberately add another existing user as an admin; restrict shell/database access accordingly.

Both private workspace pages and APIs require active **database membership** in the selected company. `ADMIN_USER_IDS` no longer grants access. New registrations choose/create a company or accept an invitation through `/companies` and `/invite`. Admin lookup is limited to that company's memberships and explicit access requests. Profile names/emails are read-only in company administration.

Alternatively, after migrations, `pnpm auth:seed-admin` creates an auth account and initializes its database membership. Existing roles/active state are preserved, rather than reset by rerunning a seed. Never put seed passwords into deployed environment variables.

Administrators use **Administration → Account requests** (`/admin/accounts`) to review explicit requests to their company, inspect email-verification status, select a role, and approve access. New access requires verified email ownership. Search/status filters remain paginated and company-scoped; unrelated registrations are excluded even if they have not joined any company. Activation uses the audited, version-checked membership endpoint and does not mark an email verified. Existing membership reactivation preserves the legacy access policy.

## Data and authorization

Tables: `tm_workspace`, `tm_membership`, `tm_project`, `tm_task`, `tm_activity`, `tm_audit`, `tm_join_request`, `tm_invitation`, `tm_platform_admin`, `tm_platform_audit`, plus migration ledger `tm_migration`. Better Auth owns its existing auth/session tables.

Migration `002_server_only_access.sql` enables RLS without browser policies on these tables and Better Auth's tables. Supabase's browser roles cannot access their rows directly. The trusted server database role must own the tables or have `BYPASSRLS`; server APIs enforce Better Auth sessions and workspace roles. Supabase Auth accounts and JWTs do not replace Better Auth accounts or grant workspace membership.

- The server validates the selected company cookie against the session's active membership. Browser workspace mutations require a matching `X-Company-ID`; stale-tab selections are rejected. `WORKSPACE_ID` is now only a CLI bootstrap/health target. Requests never supply an authoritative actor or role. See [MULTI-COMPANY.md](MULTI-COMPANY.md).
- An authenticated account without active membership receives 403. Public signup never creates a membership automatically.
- Admins manage workspace settings and memberships. Company Admins manage all projects/tasks **within this configured workspace**. Members access only their assigned work.
- Members can create tasks assigned to themselves, initially To do. They read their currently assigned tasks/activity and update status or completion of existing checklist items. Assignment, task metadata edits, and archive controls remain Admin-only. They may read workspace settings, projects, and a minimal team directory (names, IDs, active state, roles). Full membership/email details and exact-email account lookup are Admin-only.
- Client labels and browser-local demo roles do not grant permissions. The shared UI derives capabilities from the database viewer role returned by the API.
- Membership/project/settings changes write audit records. Task changes and their before/after activity event commit together or roll back together.
- Task completion sets `completed_at`; reopening clears the current timestamp while retaining prior completion events.
- Membership deactivation preserves task references, blocks future workspace access, and revokes all of that user's Better Auth sessions (including sessions used for other workspaces).
- The last active admin cannot be demoted/deactivated. Workspace-level transaction locks serialize writes and membership checks so eligibility/last-admin checks cannot race. This favors correctness for the initial small company; review locking granularity when scaling.
- Projects can be renamed/archived/restored without changing task references. New assignments require active members and projects; old references survive deactivation/archiving.
- There is no hard-delete API. Activity is read-only through the API. Database-owner access is privileged and is not constrained by application permissions.

## HTTP contract

Base: `/api/workspace`. All requests require a valid Better Auth session cookie. Responses use `Cache-Control: private, no-store`. Mutations also require `Content-Type: application/json` and an `Origin` exactly matching `BETTER_AUTH_URL`'s origin. Maximum request body is 64 KiB.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/api/workspace` | Workspace settings |
| GET | `/api/workspace/snapshot` | One permission-checked read of settings, directory, projects and visible tasks for refresh |
| PATCH | `/api/workspace` | Admin updates name/description/timezone/week start |
| GET | `/api/workspace/members` | Admin lists registered memberships |
| GET | `/api/workspace/directory` | Members see minimal directory profiles without email addresses |
| POST | `/api/workspace/member-lookup` | Admin looks up a member or pending request within this company by exact email |
| PUT | `/api/workspace/members/:authUserId` | Admin approves a verified company access request or updates an existing membership |
| PATCH | `/api/workspace/members/:authUserId` | Same membership operation; requires version when updating |
| GET | `/api/workspace/projects` | List projects |
| POST | `/api/workspace/projects` | Company Admin creates a project |
| PATCH | `/api/workspace/projects/:id` | Edit, rename, archive/restore |
| GET | `/api/workspace/tasks` | Tasks visible to the current member |
| POST | `/api/workspace/tasks` | Company Admin creates a task; Members create tasks assigned to themselves |
| PATCH | `/api/workspace/tasks/:id` | Authorized edit/status change/archive/restore |
| GET | `/api/workspace/activity` | Activity for currently visible tasks |
| GET | `/api/workspace/report` | Historical daily activity filtered by date/actor/project, with full-result summaries |
| GET | `/api/workspace/history` | Read-only task history; current task owners or their own past contributions |

Collection reads accept `?limit=50&cursor=...`, with a maximum limit of 100. They return `{ items, nextCursor }`. Follow `nextCursor` to retrieve subsequent pages; no silent full-list truncation. Task/project IDs are server-generated UUIDs. Responses currently expose database column names in snake_case; mutation JSON uses the fields below.

Allowed mutation fields:

- Workspace: `name`, `description`, `timezone`, `weekStartsOn`, `version`.
- Membership: `role` (`Admin` (Company Admin), `Member`), `active`, `version`.
- Project: `name`, `description`, `archived`, `version`.
- Task: `title`, `description`, `descriptionDoc`, `color`, `projectId`, `assigneeId`, `status`, `priority`, `endDate`, `dueDate` (legacy), `subtasks`, `scheduledStart`, `scheduledEnd`, `allDayDate`, `archived`, `version`.

Existing records require the last read `version`. Successful updates increment it. Stale saves return 409; reload before retrying instead of overwriting other users' work. When updating an existing assigned task, Members can submit only `status`, `subtasks` (completion only), and `version`. On creation, Member assignment is enforced as the acting user and status defaults to To do and priority to Low; another assignee, another initial status, and archive flags are rejected.

Dates are `YYYY-MM-DD`. Scheduled instants require an explicit offset or `Z`. Provide both scheduled start/end with end after start, or an all-day date; do not mix them. New forms use one `endDate`, which must match the scheduled end date for timed tasks and cannot precede an all-day start. Legacy `dueDate` remains supported for existing independent deadlines; do not submit both date fields. Use `null` to clear a schedule/assignee/end date; switch both schedule endpoints to null when changing to all-day.

Example project creation:

```json
{ "name": "Site works", "description": "Inspections and site coordination" }
```

Example task creation (substitute IDs returned by the APIs):

```json
{
  "title": "Review structural drawings",
  "projectId": "project-uuid-from-api",
  "assigneeId": "registered-auth-user-id",
  "status": "To do",
  "priority": "High",
  "dueDate": "2026-11-03",
  "allDayDate": "2026-11-02"
}
```

Example Member progress update:

```json
{ "version": 1, "status": "In progress" }
```

Errors: 400 invalid fields/references, 401 no valid session, 403 missing membership/role or invalid origin, 404 inaccessible/missing record, 409 duplicate/stale/last-admin conflict, 413 oversized body, 415 wrong content type, 503 incomplete configuration/schema. Internal errors return a generic 500 without database details or credentials.

## Verification

Run `pnpm test:workspace`. Tests use [PGlite's ephemeral PostgreSQL engine](https://pglite.dev/docs/api); no `.env` file, hosted database, or production user account is used. The test adapter serializes a single embedded connection. Client tests also verify timezone handling, preservation of scheduled intervals, and loading beyond 100 records. Tests do not simulate independent PostgreSQL connections contending for locks; include a multi-connection Neon development smoke before company rollout.

Covered: migration preview/checksums/reapply, empty/idempotent bootstrap, membership/role enforcement, cross-workspace IDs, task versions, completion/reopen events, forced activity-insert rollback, duplicate project names, archival/reference preservation, invalid schedules, pagination, deactivation/session revocation, last-admin protection.

For full-stack verification, run `pnpm build` then `pnpm test:workspace-ui`. It uses PGlite's local socket, the real `pg` driver, Better Auth migrations and sessions, an isolated production-mode Next.js server, and separate Edge browser contexts. Test-only accounts/data are created in ephemeral memory and removed on teardown. `DATABASE_POOL_MAX=1` is used for the single-connection embedded engine; normal deployments default to 5 connections. It verifies actual browser login, pending membership, member addition, project/task/settings saves, two-user progress, draft preservation on 409, directory privacy, project renaming, mobile containment, and deactivation/session revocation.

## Connected UI behavior and remaining work

- Initial page rendering reads membership, team settings, directory, projects and visible tasks in one SQL snapshot, then supplies the mapped data to the provider. Hydration does not repeat the read. Manual/focus refresh uses `GET /api/workspace/snapshot` with a fresh session and the same live membership/task scope. Administrators receive directory emails and membership versions; other roles do not. Members receive only their assigned tasks. No records are truncated at 100, and authenticated data is not written to browser storage.
- Task saves apply the server-confirmed task row and version directly to the existing snapshot, using the same timezone/project mapping as initial load. Older in-flight refreshes are invalidated so they cannot overwrite a saved task. Task saves do not wait for a second workspace read; directory and role changes still refresh the full snapshot. No optimistic success is shown before the server commits.

- Team pages share the persistent layout under `app/(team)/`: the sidebar and data provider stay mounted during navigation, including browser Back/Forward. The initial data load runs when entering the app; page switches reuse the loaded data and show a small navigation indicator. Refresh-on-focus and manual Refresh data retrieve current records. Public preview and sign-in remain outside this layout.
- The saved light/dark preference is applied by a small inline script in the document head before the first paint. Theme CSS also follows this document preference before React hydrates, including loading and access screens. No database lookup is needed to determine the theme.
- Saves wait for server confirmation. Loading/retry states are available. A 409 keeps the draft open and offers explicit discard/reload; other save errors remain visible in the editor. Committed creations are not retried automatically if the follow-up read fails.
- Existing scheduled instants survive metadata-only edits. The editor supports optional due date, all-day tasks, timed start/end, and an end date for work crossing midnight. Times are interpreted in the workspace timezone. Clearing the date creates an unscheduled task.
- Calendar → report navigation opens the selected day's planned tasks. Daily activity/history now use recorded snapshots, actor attribution, local-day bounds, and date/user/project/view URL filters. See [DAILY-REPORTS.md](DAILY-REPORTS.md) for counting and permission rules.

Remaining work:

1. Configure actual account verification/recovery email delivery when a sender domain is available; UI and transport are implemented. Invitation links can already be copied and accepted.
2. Add optional narrative work updates, report export/printing, and further search/filter persistence.
3. Add day/week calendar views if needed. Confirmed task archive/restore, deadline summaries/filters, and task history are implemented.
4. The configured Supabase database now has both migrations and an active administrator. Configure the intended Vercel deployment, then run hosted authenticated smoke checks with independent connections, expired sessions, and two devices. None of these production changes run automatically from tests/builds. See [READINESS.md](READINESS.md).

The runtime build flagged vulnerabilities in Next.js 16.4.0. Next.js and its ESLint configuration were patched to 16.4.1, the advisory's patched release: [Next.js advisory](https://github.com/advisories/GHSA-2464-fhr4-w9xw). Recheck dependency audit as part of release validation.


## Page-load audit (2026-12-11)

The repeatable `pnpm profile:pages [label]` audit starts an isolated production
server and temporary PGlite database with 120 tasks. Run `pnpm build` first.
It profiles every canonical page, relevant role, and legacy redirect, plus
sidebar navigation and repeated focus. It never loads production accounts or
writes hosted data. `--dev --quick` checks the corresponding development paths.
JSON results are saved under `.artifacts/page-loads-<label>.json`.

The SQL preload is restricted to the profiling child process. Counts include
background prefetch and permission/session reads, so this table measures avoided
work, not a promise about hosted response times. Browser `settledMs` includes
network-idle waiting; it is not a time-to-interactive or Core Web Vitals score.
Development results vary with compilation and browser/module caches. SQL tracing
is disabled in development to avoid interfering with Hot Module Replacement;
SQL counts are measured only in the production profiling process.

| Role | Requested page | SQL before | SQL after | API reads before / after |
| --- | --- | ---: | ---: | ---: |
| public | `/` | 0 | 0 | 0 / 0 |
| public | `/sign-in` | 0 | 0 | 0 / 0 |
| public | `/sign-up` | 0 | 0 | 0 / 0 |
| public | `/forgot-password` | 0 | 0 | 0 / 0 |
| public | `/reset-password` | 0 | 0 | 0 / 0 |
| public | `/verify-email` | 0 | 0 | 0 / 0 |
| public | `/invite` | 0 | 0 | 1 / 0 |
| public | `/preview` | 0 | 0 | 0 / 0 |
| admin | `/admin` | 35 | 9 | 0 / 0 |
| admin | `/admin/projects` | 17 | 7 | 0 / 0 |
| admin | `/admin/users` | 35 | 7 | 2 / 0 |
| admin | `/admin/settings` | 17 | 7 | 0 / 0 |
| admin | `/tasks` | 13 | 4 | 0 / 0 |
| admin | `/calendar` | 26 | 8 | 0 / 0 |
| admin | `/reports` | 24 | 14 | 1 / 1 |
| admin | `/settings` | 13 | 4 | 0 / 0 |
| admin | `/team` | 52 | 14 | 2 / 0 |
| admin | `/dashboard` | 51 | 15 | 0 / 0 |
| admin | `/admin/accounts` | 52 | 22 | 2 / 1 |
| admin | `/account` | 4 | 3 | 0 / 0 |
| admin | `/companies?switch=1` | 4 | 3 | 0 / 0 |
| admin | `/enter` | 38 | 11 | 0 / 0 |
| admin | `/set-password` | 41 | 13 | 0 / 0 |
| member | `/tasks` | 5 | 4 | 0 / 0 |
| member | `/reports` | 16 | 14 | 1 / 1 |
| member | `/account` | 4 | 3 | 0 / 0 |
| member | `/companies?switch=1` | 4 | 3 | 0 / 0 |
| platform | `/platform` | 4 | 3 | 0 / 0 |
| platform | `/platform/companies/smoke-company` | 4 | 3 | 0 / 0 |
| platform | `/account` | 4 | 3 | 0 / 0 |
| admin | `/join-company?company=smoke-company` | n/a | 3 | n/a / 0 |
| password setup | `/set-password` | n/a | 2 | n/a / 0 |

Join-company and required-password-setup checks were added after the initial
baseline, so their before values are unavailable. The setup row uses a dedicated
temporary identity; the Admin `/set-password` row above measures its normal redirect.

Changes made:

- Team mounts Invitations and Account access on first visit, retaining their
  mounted state afterward so drafts and filters survive tab switches.
- Protected navigation/record links avoid speculative prefetch. Sidebar buttons
  no longer start separate hover and focus prefetches before the real navigation.
- Secondary demo/home links do not download the full workspace in the background.
- Concurrent workspace refreshes share an in-flight request. A committed write
  waits out an older refresh and then reads again, preserving post-save freshness.
  Five simultaneous focus events now cause one snapshot read rather than five.
- Better Auth's supported PostgreSQL joins read the live session and user in one
  query. Session caching remains disabled; password setup, membership, company
  suspension, permission enforcement, and revocation still use live checks.
- The platform company list reuses its server-provided initial data in development
  as well as production; effect replays no longer issue an extra initial query.
- An invitation page without an invitation token no longer queries company access.

A separate read-only `SELECT 1` check of the configured remote database from this
machine took 234-243ms per warm round trip and 1.75s for the first connection.
Database/application region proximity remains relevant; no hosting regions,
production credentials, database records, or deployment settings were changed.

Live unauthenticated checks of `taskmanager-alpha-sable.vercel.app` succeeded for
the public pages. `/tasks` currently shows "Sign-in is being set up", so live
authenticated Admin/Member timings could not be verified. Those paths were
measured against the isolated production build. Local improvements require the
normal deployment process before they affect that hosted site.

Validation passed: `pnpm lint`, `pnpm build`, `pnpm test:auth` (8 tests),
`pnpm test:workspace` (48 tests), and both isolated browser suites. Browser
regressions verify that unopened Team panels send no requests and that repeated
focus events share one refresh while a committed save still receives a newer
snapshot afterward. Production and development route profiles completed; no
production data was changed by the profiling fixtures.

Task presentation accepts the seven legacy preset keys (default blue) or a six-digit
`#RRGGBB` color, enforced by the API and a database check. It also stores an optional
validated rich-text document. `description` remains canonical plain text for
reports, exports, and legacy clients. Unsupported nodes, arbitrary HTML
attributes, links, excessive nesting and overlong descriptions are rejected.
Existing Member task edits still accept status and checklist completion only.

Account birthdays use `GET/PATCH /api/account/profile`. The authenticated user
is always the subject; no other user ID is accepted. Updates require the last
read version (zero for a new profile). Only month/day and a sharing flag are
stored, with no year or age. Workspace snapshots include shared birthdays for
active members of that company only. The table has RLS with no browser policies.
Calendar birthday items are display entries, not tasks or activity events.
