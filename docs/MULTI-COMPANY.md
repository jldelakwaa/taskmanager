# Multiple-company foundation

Implemented and verified on 2026-12-02 (Asia/Manila).

## What is implemented

- `/companies`: create a company, request access using its address, view pending requests, and select an existing membership.
- Each company has its own owner, Company Admin/Member roles, branding, settings, projects, tasks, history, and daily reports.
- One login can belong to several companies with different roles. Fresh sessions with multiple memberships must choose a company.
- `/admin/accounts`: shows only this company's memberships and explicit join requests. Unrelated registrations and other companies' users are not searchable here.
- `/admin/settings`: name/logo settings, company address, seven-day invitation links, invitation revocation, and confirmed ownership transfer to another verified active administrator.
- `/invite`: sign in/register using the invited email, verify email ownership, and explicitly accept. Acceptance never silently changes an existing active membership's role.
- `/platform`: explicitly granted platform administrators can list customer companies and pause/reactivate service, with an audit trail. Platform privilege does not grant access to tenant tasks, reports, or member directories.

The existing custom `tm_membership` table remains the single role/membership authority; there is no second organization membership system.

## Interface conventions

Platform administration and company selection share the workspace's theme colors, sidebar/header proportions, buttons, dialogs, and account controls. Platform companies appear in a responsive table with server-side search/status filters and cursor pagination. Pause/reactivate actions live in each row's menu and require confirmation. Company creation and access requests open in dialogs, keeping memberships as the main content on My companies.

Public account screens share the sign-in logo/header. Verification and recovery state text reflects actual availability; unavailable services do not display instructions for missing input fields. Invalid verification-link errors take priority over success URL flags. Home-page wording describes multiple companies and differentiates recorded activity from planned work.

The workspace keeps keyboard search but omits its visible Ctrl K hint, repeated page breadcrumbs, and redundant save/helper labels. The demo uses one visible badge on desktop/mobile. Company selection, error messages, field labels, permission enforcement, and data isolation are retained.

## Onboarding and verification

Company creators, people requesting company access, and invitation recipients must have `user.emailVerified=true` in the database. This is checked afresh on the server. A new join request cannot be approved until email ownership is verified. Existing memberships retain access; the legacy administrator is not locked out by this change.

Email delivery remains deliberately pending. Invitation links can be copied and shared manually; no email is sent by invitation creation. Verified Google accounts can complete company onboarding once OAuth is configured correctly. Email/password users must complete the email verification flow once delivery is configured. Signing up alone never grants company membership.

Companies may have up to five companies per owner during the pilot. Each company may create up to 50 invitations per hour. These are server-enforced pilot abuse limits, not paid subscription entitlements. Join requests are also bounded per identity.

## Company selection and request isolation

The selected company is stored in an HttpOnly, SameSite=Lax cookie, Secure for HTTPS deployments. Its value is a selector, never authorization. Each request rechecks the authenticated user's active membership and the company's service status. With no selection, a single active membership can open automatically; multiple memberships require a choice.

The rendered app carries `data-company-id`. Browser API requests send it as `X-Company-ID`. Workspace mutations require the header, and all supplied values must match the server-validated selection. This prevents an old tab's editor from writing to a newly selected company. Switching companies performs a full navigation so mounted data and router caches from the previous company are discarded.

Company and workspace APIs check exact application Origin for mutations, bound/validate JSON bodies, reject extra fields, and return private/no-store responses. Existing workspace queries, report queries, references, and version checks remain company-scoped.

Invitations store only a SHA-256 token hash. Raw tokens are returned once to the creating administrator. Shared links carry the token in a URL fragment so it is not sent in a page request or referrer. Acceptance reads it into per-tab session storage, removes the fragment, checks the logged-in verified email, expiry/revocation/use state, and consumes it transactionally. Reissuing an invitation invalidates the previous link. Tokens never appear in invitation lists or audit details.

All new tables enable RLS with no browser policies. The application still uses a trusted database owner/server connection: RLS blocks direct browser roles, while tenant authorization is enforced by the server's membership checks and company-scoped SQL. Database-owner credentials remain privileged. Do not treat the current RLS configuration as a tenant policy protecting arbitrary owner-issued SQL.

Deactivating a member blocks that company's reads/writes immediately. Their login sessions are preserved if they still have another active company membership. Owners cannot be demoted or deactivated until ownership is transferred. Existing last-admin and version-conflict protection remains enforced.

## Migration and platform administration

`003_companies.sql` is additive. Existing workspace IDs and business records are preserved; company addresses, branding and ownership are added. The oldest active administrator becomes the owner of an existing company. Coliconstruct retains its original logo. New companies start empty and display their own name until a logo is set.

`WORKSPACE_ID` remains a trusted CLI bootstrap/health-check target, not the runtime tenant selection mechanism.

For an existing installation, preview and back up before applying:

```powershell
pnpm companies:upgrade
pnpm companies:upgrade --apply
pnpm db:check
pnpm workspace:check
```

The upgrade requires exactly one existing active administrator selected by `ADMIN_SEED_EMAIL` (or a single active admin when that variable is absent). It writes an ignored `.artifacts/companies-before-*.json` business backup, applies only the company migration, compares all pre-existing business fields/rows, and grants that selected account platform administration. It never resets passwords or seeds customer records. Use it only when explicitly intending that platform grant. Ordinary `pnpm workspace:migrate` applies the schema without granting platform access.

For a separately designated, already registered platform administrator:

```powershell
pnpm platform:grant-admin --email=owner@example.com
pnpm platform:grant-admin --email=owner@example.com --apply
```

Platform grants are never inferred from company-admin roles and do not run at startup/build time. Keep these CLI commands restricted to trusted operators. No public platform-role-grant endpoint exists.

The configured database was upgraded after a preview and backup. Its existing company, membership, project/task counts, and audit records passed the preservation comparison. At the user's request, the existing Coliconstruct administrator received platform access. A real login against the configured database/local app confirmed the preserved company, ownership, and platform page without creating/editing business records. Health checks passed for all 16 expected tables, verified TLS, RLS/browser-role protection, valid constraints/indexes, valid company owners, and zero pending migrations.

Keep the additive schema when rolling back application changes. Once multiple companies exist, do not roll back to the old single-company/global-registration application. Restore procedures must be tested separately; backup creation and preservation checks do not prove restore recoverability.

## Validation

`pnpm test:workspace` includes migration-preservation and multi-company database tests. They cover scoped account requests/lookup, altered company/record IDs, invitations and token replay/expiry/revocation, company-specific roles, owner transfer, paused company access, platform privilege separation, and browser-role restrictions.

`pnpm test:companies-ui` uses independent browser contexts and an isolated ephemeral PostgreSQL socket. It exercises real login, company creation, request/approval, separate projects/tasks, custom branding, invitation acceptance, differing roles across companies, stale-tab save rejection, mobile selection, fresh-session company choice, and platform pause/reactivation. `pnpm test:workspace-ui` retains the existing full workflow checks. No hosted test companies or business data are seeded.

The embedded test database serializes its database connection. Hosted contention/load tests with independent write connections, disaster recovery, and final production OAuth/email checks remain rollout work.

## Before selling publicly

The foundation is ready for a controlled company pilot, not an advertised paid self-service service. Still required: correct production deployment configuration, verified email delivery/OAuth, customer support and privacy/terms, backup restoration exercises, usage/load monitoring, subscription/payment rules and enforcement, cancellation/export/retention policies, and a product branding decision. Company branding is separate from the existing Coliconstruct public marketing/sign-in presentation, which remains unchanged until product branding is selected.

## Role navigation

Separate seeded accounts use `ADMIN_SEED_EMAIL`, `ADMIN_SEED_NAME`, and `ADMIN_SEED_PASSWORD` for Company Admin (`pnpm auth:seed-admin`), and `ADMINPLATFORM_SEED_EMAIL`, `ADMINPLATFORM_SEED_NAME`, and `ADMINPLATFORM_SEED_PASSWORD` for Platform Admin (`pnpm auth:seed-platform-admin`). Keep these in ignored `.env`; passwords require 12–128 characters. Platform seeding adds no company membership. Company seeding grants no platform access. Both commands require `--existing-user` to reuse an account and never reset an existing password or overwrite a company role. Existing administrators and owners are preserved.

There are three roles: Platform Admin, Company Admin, and Member. Company Admin is stored as `Admin` for compatibility; ownership remains a transfer safeguard, not another role.

- Sign-in resolves through `/enter`: Platform Admin opens `/platform`; Company Admin opens `/admin`; Member opens `/tasks`. Invitation acceptance and explicit company selection resolve the selected membership, without returning dual-role accounts to the platform.
- Platform has one Companies directory. Company names open `/platform/companies/[id]` for service status, owner and administrator contacts. Business access still requires an independent company membership. The account menu switches between platform and company contexts.
- Company Admin sees Overview, Projects, Tasks, Team, Reports, Settings. Team combines members, invitations and access requests; Settings includes company branding and ownership. Members see My tasks and My reports, with preferences in the account menu.
- `/dashboard`, `/team`, `/calendar`, and `/admin/accounts` remain compatible redirects. Company page guards and database authorization enforce the same roles as the sidebar. Calendar is a task view.
- Migration 004 restricts memberships and invitations to Admin/Member. It refuses existing Manager entries so conversion is reviewed rather than silently changing access. The configured database had no such entries before this change.

Preview the constraint upgrade with `pnpm companies:roles`; apply with `pnpm companies:roles --apply`. The command saves a local backup and verifies that all ten business/access tables remain unchanged.

Authenticated headers keep account controls on the right; appearance is under account preferences (`/settings`) or platform account settings (`/account`). Public preview controls remain available without an account.

Navigation reads use a single SQL statement for company selection, membership validation, and role context. Directory and platform detail reads also use one statement. Initial company lists render on the server rather than waiting for a second browser request. React request memoization shares session and company context only within a render request; permissions are not cached across requests. Admin page guards use the lightweight role context rather than reloading the task snapshot. Business writes still validate membership inside their own locked transaction.
