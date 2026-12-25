# Task Manager

Next.js application with isolated company workspaces, Better Auth, email/password authentication, optional Google sign-in, and PostgreSQL sessions. Coliconstruct remains the original company.

See [docs/MULTI-COMPANY.md](docs/MULTI-COMPANY.md) for company creation/selection, verified onboarding, invitations, ownership, separate platform administration, migration evidence, and remaining commercial rollout work.

See [ROADMAP.md](ROADMAP.md) for the reviewed implementation status, next build phases, proposed data model, and application flow.

See [docs/READINESS.md](docs/READINESS.md) for the 2026-12-02 database health results, deployment configuration finding, deadline/archive controls, and intentionally pending email delivery. `pnpm db:check` checks the configured database without changing records.

The connected workspace is documented in [docs/WORKSPACE-BACKEND.md](docs/WORKSPACE-BACKEND.md): versioned migrations, database memberships, projects/tasks, authorization, version conflicts, and activity/audit history. Authenticated screens now load/save through these APIs; only the public preview and unconfigured local development mode use sample data. `pnpm test:workspace` runs isolated PostgreSQL and client tests without requiring account setup.

## Public home page and workspace preview

Run `pnpm dev` and open http://localhost:3000. The public product page introduces the task manager with the company logo, white and blue theme, interactive product views, feature explanations, workflow, FAQs, and links to the preview and team sign-in. It works before database setup. Public account access and launch details are presented as upcoming; there are no fabricated customer claims, pricing, or contact forms.

The full interactive workspace is available at http://localhost:3000/preview. The authenticated workspace remains at `/dashboard`.

The public page has a blue-tinted sticky navigation bar that keeps its color while shrinking after scrolling, plus a moon/sun theme toggle. The selected light or dark theme is remembered in browser local storage. Theme colors are scoped to the public page.

The preview includes daily, table, and monthly calendar views; task creation and editing; status changes by dropdown or drag; search and filters; and planned daily tasks per user. Sample tasks and team members are illustrative. Edits are saved only in browser local storage and are separate from authenticated company records. Recorded activity and task history are available in the authenticated workspace; the preview does not invent historical records.

## Shared workspace and administration

The workspace has real page routes and a shared sidebar:

| Route | Page |
| --- | --- |
| `/companies` | Company memberships, selection, company creation and access requests |
| `/invite` | Accept a company-specific invitation using a verified account |
| `/platform` | Create companies and Company Admin accounts; manage company service access |
| `/dashboard` | Task summary, daily agenda, and team progress |
| `/tasks` | Task table, daily and calendar views, search, filters, creation, and editing |
| `/calendar` | Monthly calendar and date links to reports |
| `/reports` | Recorded daily activity by actor/project, plus planned tasks by assignee |
| `/team` | Searchable workspace directory with counts for tasks the viewer can access |
| `/settings` | Shared light/dark appearance preferences |
| `/admin` | Administration summary |
| `/admin/users` | Registered membership, real workspace roles, deactivation/reactivation |
| `/admin/projects` | Shared projects, renaming, descriptions, archiving, and restoration |
| `/admin/settings` | Workspace name, description, and calendar week start |

In local development with authentication unconfigured, these pages remain an explicitly labeled browser-local prototype. In production, missing auth configuration shows a setup message. The public `/preview` always uses isolated browser-local sample data.

Once authentication is configured, private pages require a valid session and active database membership. Admin routes require the database Admin role. `ADMIN_USER_IDS` is no longer an authorization mechanism. Accounts without membership see an access-pending screen; missing application tables show a setup screen. Editing browser-local sample roles does not grant access.

Tasks, members, projects, and settings are shared within each company through PostgreSQL. Members update their assigned task progress; Company Admins manage that company's tasks. Administrators approve company-specific access requests, copy/revoke invitation links, and manage existing memberships. They cannot browse unrelated registered accounts. Saves wait for server confirmation, version conflicts keep the current form open, and Refresh data retrieves the latest authorized records. Theme preferences remain browser-local.

Daily reports now separate **Activity** from **Planned tasks**, with date/user/project filters saved in the URL. Task history shows who changed which fields and when. Historical attribution survives reassignment and later edits; Member access remains scoped. See [docs/DAILY-REPORTS.md](docs/DAILY-REPORTS.md) for counting rules, timezone boundaries, and permissions.

Sign-in and sign-up share the home page's branding, gradient palette, and saved light/dark preference. Password visibility and existing validation are preserved. Database and Google OAuth configuration are still required for real sign-in.

## Local configuration

Node 24 and pnpm are used by this project. A git-ignored `.env` has been prepared locally with generated authentication and local database secrets. `.env.example` documents the variables without secrets.

If setting up another checkout, copy `.env.example` to `.env`, then generate independent secrets:

```powershell
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64"))'
```

Set `BETTER_AUTH_SECRET` to the generated value. Keep `BETTER_AUTH_URL=http://localhost:3000` for development.

## PostgreSQL

The selected setup is hosted PostgreSQL using Supabase. No local PostgreSQL server or Docker installation is needed. Set `DATABASE_URL` in your local and deployed environments; a newly copied `.env.example` leaves it blank. Apply both auth and workspace migrations to the chosen database before using the connected screens. Better Auth continues to manage application accounts and sessions; Supabase provides the PostgreSQL database.

### Hosted PostgreSQL with Supabase

1. In your Supabase project, open **Connect** and select **Session pooler** (port 5432, IPv4 compatible).
2. Copy its PostgreSQL URL into `DATABASE_URL` in your ignored `.env`. An exported `POSTGRES_URL_NON_POOLING` using the session pooler on port 5432 also works. URL-encode reserved characters in the password.
3. Set `DATABASE_SSL_CA_FILE=supabase/prod-ca-2021.crt` to use the supplied public root CA. Alternatively, set `DATABASE_SSL_CA` to the PEM certificate text in a hosted secret. The driver verifies the certificate and hostname; URL SSL flags cannot override this configuration.
4. Set a random `BETTER_AUTH_SECRET` and keep `BETTER_AUTH_URL=http://localhost:3000` locally. Use the actual HTTPS application origin when deploying.
5. Run `pnpm auth:check`, `pnpm auth:migrate`, `pnpm workspace:check`, then `pnpm workspace:migrate`.
6. Seed the first administrator as described below, then restart the app.

The existing `pg` driver connects to Supabase; no Supabase SDK or Supabase Auth migration is required. The app and all CLI commands share the same TLS configuration. The certificate is included in Next.js deployment tracing. Configure `DATABASE_URL`, the CA variable, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `WORKSPACE_ID` in deployed environments too; seed credentials stay local.

Migration `002_server_only_access.sql` enables RLS on application and Better Auth tables with no browser policies. Supabase browser roles cannot access their rows directly. The server connection must use the table owner or a trusted `BYPASSRLS` role; workspace permissions remain enforced by the Next.js APIs. No projects or tasks are seeded.

References: https://supabase.com/docs/guides/database/connecting-to-postgres and https://node-postgres.com/features/ssl

### Optional alternative: local PostgreSQL with Docker Desktop

Docker Desktop must be installed and running. The included Compose configuration binds PostgreSQL to localhost port 5433 and stores data in a persistent volume.

1. Set `POSTGRES_PASSWORD` in `.env` (already generated in this checkout).
2. Set `DATABASE_URL=postgresql://taskmanager:YOUR_POSTGRES_PASSWORD@localhost:5433/taskmanager`, substituting the same password. URL-encode reserved characters if you choose your own password.
3. Start PostgreSQL:

```powershell
pnpm db:up
```

`pnpm db:stop` stops the database while preserving its data. Changing `POSTGRES_PASSWORD` later does not change an existing database user's password.

### Create authentication tables

```powershell
pnpm auth:check
pnpm auth:migrate
pnpm dev
```

`auth:check` previews required schema changes. `auth:migrate` applies Better Auth's migrations, including the database-backed rate-limit table. Review the preview before applying to an existing database.

Visit http://localhost:3000/sign-up to create an account.

### Seed the first administrator

First run `pnpm workspace:check` and `pnpm workspace:migrate`. Set `ADMIN_SEED_EMAIL` in your ignored `.env` to the company administrator's email. Optionally set `ADMIN_SEED_NAME` and a 12-128 character `ADMIN_SEED_PASSWORD`. With no password set, the command generates a strong password and saves it in an ignored `.artifacts/company-admin-credentials-*.txt` file; it never prints passwords.

```powershell
pnpm auth:seed-admin
```

The seed creates a real Better Auth email/password account using its password hashing and initializes database Admin membership for `WORKSPACE_ID` (default `coliconstruct`). Existing membership roles/active state are preserved on repeats. It does not verify the email, create a login session, or reset existing passwords. To initialize membership for an existing account, run `pnpm auth:seed-admin --existing-user`. Deliberate role changes for an existing membership belong in the administrator UI.

For a separate Platform Admin account, set `ADMINPLATFORM_SEED_EMAIL`, `ADMINPLATFORM_SEED_NAME`, and `ADMINPLATFORM_SEED_PASSWORD` in `.env`, then run `pnpm auth:seed-platform-admin`. This grants platform administration without company membership. Use `--existing-user` to reuse an existing account without resetting its password. Company seeding does not grant platform access; neither command removes existing administrators.

Platform Admin creates companies with company name and email. Each new Company Admin receives a unique temporary password shown once to the Platform Admin. Share it privately. Existing accounts keep their password. Company codes are generated automatically. New administrators must replace their temporary password at `/set-password` before any company page or API can be used. This does not require email delivery. Existing accounts retain Account settings for ordinary password changes. Apply migration 006 before deploying this flow. Ordinary accounts cannot create companies. See [the provisioning flow](docs/MULTI-COMPANY.md#platform-company-provisioning).

For an existing account without the password-seeding workflow, set `WORKSPACE_ADMIN_USER_ID` to its auth user ID and run `pnpm workspace:init`. This also preserves existing membership state. In Vercel, set the same `WORKSPACE_ID`, the database/auth configuration, and redeploy the reviewed code; do not add seed passwords to Vercel. Sign in and open `/admin`. Remove local seed password variables after setup and store generated credentials securely. Do not run seed/init commands automatically during builds or application startup.

## Google sign-in

1. Open https://console.cloud.google.com/ and select or create a project.
2. Configure the Google Auth Platform branding, audience, and OAuth consent screen. Add test users if the application is in testing mode.
3. Create an OAuth client ID with application type **Web application**.
4. Add authorized JavaScript origin `http://localhost:3000`.
5. Add this exact authorized redirect URI: `http://localhost:3000/api/auth/callback/google`.
6. Put the client ID and secret in `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
7. Restart the app. For a production build, rebuild after changing provider configuration.

Both Google variables must be set before the Google button is enabled. The client secret remains on the server. PostgreSQL is also required for Google sign-in.

For deployment, set `BETTER_AUTH_URL` to the public HTTPS origin and register its `/api/auth/callback/google` redirect URI with Google.

Reference: https://better-auth.com/docs/authentication/google

## Current authentication behavior

- `/sign-in` and `/sign-up`: email/password forms and Google sign-in.
- Workspace routes: server-validated session plus active database membership when configured; production setup errors never fall back to sample records.
- `/`: public product presentation page.
- `/preview`: browser-local sample workspace, separate from the authenticated dashboard.
- `/api/auth/*`: Better Auth endpoints; return 503 until environment configuration is present.
- Passwords require 12-128 characters; Better Auth hashes them.
- Sessions expire after seven days and refresh after one day of activity.
- Rate limits persist in PostgreSQL, including five email login attempts per minute.
- Signup is public but never grants company membership. Database roles control real admin access. Invitation delivery remains pending. Configure [authentication email](#authentication-email) for recovery and verification. Existing accounts do not require verification to retain access.
- Automatic account linking is disabled until email verification is implemented. Use the original login method for an existing email address; choosing another method does not automatically merge accounts.
- Call `requireSession()` inside future protected pages, server actions, and data access functions. Future API endpoints must validate sessions and enforce task/user permissions separately. Hiding UI is not authorization.
- Session data is not placed in a shared application cache.

## Validation

```powershell
pnpm lint
pnpm exec tsc --noEmit
pnpm build
pnpm test:workspace
pnpm test:database
pnpm test:auth
pnpm test:workspace-ui
pnpm test:companies-ui
```

`test:workspace-ui` requires a fresh build and installed Microsoft Edge, or `PLAYWRIGHT_CHANNEL=chromium` with Playwright Chromium installed. It starts an ephemeral PGlite PostgreSQL socket and an isolated Next.js server with test-only credentials, then exercises real login, membership, task/project/settings saves, conflicts, deadline filters, archive/restore, password reset, and two-browser permissions. It does not load production credentials or create production accounts. Google sign-in still requires separate real OAuth/browser-consent verification. Before company rollout, also verify hosted signup/recovery and independent PostgreSQL connection behavior.

### Authentication email

For Gmail or Google Workspace, use a mailbox authorized to send Task Manager email.
Enable 2-Step Verification and create a [Google app password](https://myaccount.google.com/apppasswords)
named Task Manager if your organization allows it. In the ignored local `.env`, set
`AUTH_EMAIL_FROM` to the bare mailbox address and `GMAIL_APP_PASSWORD` to that app password.
Spaces between groups are accepted. Keep both settings server-side. Never reuse a
normal account or Kintone password. Run `pnpm auth:check-gmail` to check SMTP login
without sending email. Restart the app after changing settings.

In production configure the same secrets in the host and set `BETTER_AUTH_URL` to
the public HTTPS app origin (a stable Vercel URL is fine). Localhost links only
work on the machine running the app. Keep the Google sign-in callback registered
at that origin plus `/api/auth/callback/google`. Test a signup and a password reset
using an inbox you control. Verification links expire after one hour and reset
links after 30 minutes.

Alternatively leave `GMAIL_APP_PASSWORD` empty and use `RESEND_API_KEY` with a
verified Resend sender in `AUTH_EMAIL_FROM`. A configured Gmail mailbox takes
precedence. Delivery failures never retry through another provider.

## Field scheduling

Preview the database changes with `pnpm workspace:check`. Apply migration
015_dispatch.sql with `pnpm workspace:migrate` before enabling the pages.
Existing tasks start with empty dispatch details.

1. In Manpower & Vehicles, a Company Admin can add workers, mark drivers and register
   vehicles. Save clients and sites on the Clients page, then choose them in the project editor. Linking a worker to a
   member is optional. The link does not create an account or change access.
2. In Manpower & Vehicles, choose a company-local date and time window. Block leave
   or maintenance with the calendar icon. Blocks can span days. Create a task from Tasks
   using the available time window.
3. Enable Dispatch details for a same-day job. Start and end reserve the crew,
   drivers and vehicles from clock-in through return. Use the searchable pickers to
   select multiple entries. A crew member who drives is reserved once. Jobs can meet
   at a boundary. Use Add client in the project or task form to save and select a
   client immediately. The client remains saved if you cancel the task or project.
   The task assignee can view the details and update progress. Archiving frees
   the bookings and restoring checks availability again.
4. Copy, print or download the day's deployment sheet from Manpower & Vehicles.
   Review the contact information before sharing. Maps links open externally.
5. Open Additional settings beside the close icon on a new task. Set Repeatable
   to daily, weekly or monthly for 2–26 occurrences
   including the first. Leave WBS blank. Conflicts roll back the entire save.
   Each saved task can then be edited independently.

Run `pnpm test:workspace` for isolated database tests. After a production build,
run `pnpm test:dispatch-ui` for the Edge browser flow using temporary data.

## Account access

Run `pnpm auth:migrate` before enabling passkeys on an existing database. Set `BETTER_AUTH_URL` to the exact application origin. Use HTTPS in production or localhost in development. Passkeys are associated with the hostname where they were registered.

After signing in, open Account settings and choose Add passkey. Complete the device prompt. Use Sign in with a passkey on the same site to return. Existing email and Google sign-in methods remain available. To test the flow with an isolated database and a virtual authenticator, build the app and run `pnpm test:account-ui`.

Applicants can withdraw a pending request in Choose company. Company Admins can reject pending requests in Team under Account access. These actions are recorded in the workspace audit history. Neither changes an active membership.
