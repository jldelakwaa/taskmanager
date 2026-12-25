# Multiple-company foundation

Foundation implemented on 2026-12-02; platform provisioning flow updated on 2026-12-03 (Asia/Manila).

## What is implemented

- `/companies`: request access using a company code, view pending requests, and select an existing membership. Company creation is not available here.
- Each company has its own owner, Company Admin/Member roles, branding, settings, projects, tasks, history, and daily reports.
- One login can belong to several companies with different roles. Fresh sessions with multiple memberships must choose a company.
- `/admin/accounts`: shows only this company's memberships and explicit join requests. Unrelated registrations and other companies' users are not searchable here.
- `/admin/settings`: name/logo settings, company address, seven-day invitation links, invitation revocation, and confirmed ownership transfer to another verified active administrator.
- `/invite`: sign in/register using the invited email, verify email ownership, and explicitly accept. Acceptance never silently changes an existing active membership's role.
- `/platform`: explicitly granted platform administrators create customer companies, assign their first Company Admin, and pause/reactivate service, with an audit trail. Platform privilege does not grant access to tenant tasks, reports, or member directories.

The existing custom `tm_membership` table remains the single role/membership authority; there is no second organization membership system.

## Interface conventions

Platform administration and company selection share the workspace's theme colors, sidebar/header proportions, buttons, dialogs, and account controls. Platform companies appear in a responsive table with server-side search/status filters and cursor pagination. Pause/reactivate actions live in each row's menu and require confirmation. Company creation opens in the platform directory; access requests open in the company chooser. Both use dialogs and field-validation popups.

Public account screens share the sign-in logo/header. Verification and recovery state text reflects actual availability; unavailable services do not display instructions for missing input fields. Invalid verification-link errors take priority over success URL flags. Home-page wording describes multiple companies and differentiates recorded activity from planned work.

The workspace keeps keyboard search but omits its visible Ctrl K hint, repeated page breadcrumbs, and redundant save/helper labels. The demo uses one visible badge on desktop/mobile. Company selection, error messages, field labels, permission enforcement, and data isolation are retained.

## Onboarding and verification

Platform Admin is explicitly provisioned and can create companies without email delivery or email verification. Initial Company Admin accounts provisioned by Platform Admin can sign in immediately; their email is not falsely marked verified. Reusing an existing unverified account requires an existing active Admin membership (such as the seeded Company Admin) or the acting Platform Admin identity. Other existing accounts must verify email before being assigned. Invitation recipients must have `user.emailVerified=true` in the database. Sign-up can submit a pending company access request before verification, but that request grants no membership and cannot be approved until email ownership is verified. These conditions are checked afresh on the server. Existing memberships retain access; the legacy administrator is not locked out by this change.

Email delivery remains deliberately pending. Invitation links can be copied and shared manually; no email is sent by invitation creation. Verified Google accounts can complete company onboarding once OAuth is configured correctly. Email/password users must complete the email verification flow once delivery is configured. Signing up alone never grants company membership.

Only Platform Admin can create companies; the earlier self-service five-company pilot limit no longer applies. Each company may create up to 50 invitations per hour. This is a server-enforced abuse limit, not a paid subscription entitlement. Join requests are also bounded per identity.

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

The upgrade requires exactly one existing active administrator selected by `ADMIN_SEED_EMAIL` (or a single active admin when that variable is absent). It writes an ignored `.artifacts/companies-before-*.json` business backup, applies pending migrations and compares pre-existing business fields/rows. It never resets passwords, seeds customer records or grants platform access. Provision the separate Platform Admin with `pnpm auth:seed-platform-admin`.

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

## Company selection at sign-up

Ordinary sign-up requires the company code (the existing company slug). The same code is retained when an existing email is redirected to sign-in, when Google authentication returns, and in verification callbacks. Invitations already identify the company and skip the code field. Sign-in has no company picker; it shows a continuation notice only when the person is joining another company.

After authentication, `/join-company?company=...` shows the selected company and request status. An explicit registration/sign-in submission stores a one-use browser intent, allowing the continuation to submit the pending request. A plain page visit or prefetch creates no request. Invalid codes can be corrected without creating another account. Repeated requests are idempotent. Joining an existing membership opens it; inactive memberships require the administrator to reactivate access.

Emails identify users globally, not separately per company. Migration 005 adds `tm_user_email_normalized`, a unique index on `lower(user.email)`, including protection against concurrent or case-only duplicates. It neither merges accounts nor rewrites emails. A single user ID can hold memberships in several companies, each with its own role, approval and data access.

## Validation messages

All forms share browser constraint-validation popups through the root `FormValidation` component. Required fields, whitespace-only required text, confirmation passwords and conditional schedule fields focus the first invalid control and show a native message without inserting an error card or changing layout. Editing the field clears the custom validity state; changes to a related password/time field also clear dependent errors. HTML type, length, pattern and range validation remains active, as does server-side validation. Non-submit actions such as Google sign-up validate the company field through the same `reportFieldError` helper. Connection, permission, conflict and save errors continue using the form's error area.

## Platform company provisioning

1. Sign in with `ADMINPLATFORM_SEED_EMAIL` and `ADMINPLATFORM_SEED_PASSWORD` and open `/platform`.
2. Create company asks only for company name and company email. The company code is generated from the name, with a suffix when needed. The email identifies the first Company Admin and owner.
3. New accounts receive a unique server-generated temporary password. The Platform Admin sees it once in the creation dialog and must share it privately. Only the password hash is saved. Existing identities are reused with unchanged passwords and sign-in methods. The account, credential, company, membership and platform audit event commit atomically; an error rolls back all of them.
4. The Platform Admin keeps the current company selection and receives no implicit customer-company membership. Company details show administrator contacts and a company code with Copy and Edit actions.
5. The Company Admin signs in using the company email and temporary password for a new account, then must choose a different password at `/set-password` before accessing company pages/APIs. Existing identities use their original sign-in method and retain Account settings (`/account`) for ordinary password changes. Both work without email delivery; completing initial setup revokes every other session.
6. Members sign up with the company code, verify their email, and wait for Company Admin approval.

Only a Platform Admin can edit a company code. Codes are normalized to lowercase, must be unique, and contain 3–63 letters, numbers or internal hyphens. Saving checks the company version to reject stale edits and records a `company.code_changed` platform audit event. Share the new code for future sign-ups; the old code stops resolving. Company IDs, existing memberships, invitations, tasks and history remain unchanged. No database migration is needed for code editing.

## One administrator per scope

Migration `007_single_administrators.sql` enforces one Platform Admin and one non-removed Company Admin per company with unique indexes. It refuses unresolved duplicates instead of choosing an account. Invitations and ordinary approvals add Members; they cannot add another Company Admin. The owner can hand over administration to a verified active Member in company Settings. The outgoing admin becomes a Member, the selected person becomes the owner/Admin, and the audit event commits in the same transaction. The outgoing browser then opens its Member view.

Platform provisioning rejects the Platform Admin's email as a company administrator. Seeding is repeatable for the designated accounts and refuses to promote a second administrator; a company seed preserves an existing Member's role. The configured accounts are `adminplatform@taskmanager.test` for Platform Admin and `admintest@taskmanager.test` for Coliconstruct. The requested legacy `admin@taskmanager.test` login was removed, its sessions/credentials revoked and ownership transferred to the designated Company Admin. Its inactive archived membership and renamed identity remain only for the original audit reference; neither appears in Members/account directories. Existing business records and the remaining passwords were preserved.

Record-action buttons in tables/cards use icons with descriptive accessible names and title tooltips, as documented in `AGENTS.md`. Form submissions and confirmations keep their text. Tasks no longer shows the standalone create-a-project notice; New task remains unavailable until an active project exists, with an explanatory tooltip.

Company creation no longer uses a shared password. A temporary password is returned only for a newly created identity in the uncached creation response. No existing customer records, owners, roles or passwords are migrated by this UI/provisioning change.

Migration `006_password_setup.sql` adds an RLS-protected setup table; it does not enroll existing users. Platform provisioning inserts a setup marker and the temporary password's hash in the same transaction as a new credential identity. Reusing an existing account never resets its credentials or re-enrolls it after setup. Only a successful authenticated Better Auth password change clears the marker; wrong/weak passwords, failed saves, password resets and another provider's login cannot skip setup. The original temporary password remains rejected even if a reset changed the current credential. The server redirects protected pages to `/set-password` and returns `PASSWORD_CHANGE_REQUIRED` for company/workspace APIs until setup succeeds. The setup screen supports sign-out and independent password visibility. Ordinary existing accounts and bootstrap seeds are unchanged.

All company-code HTML patterns use Unicode-v-compatible syntax, including sign-up, the company chooser, join correction and platform editing. Spaces, underscores and leading/trailing hyphens trigger the native field popup; internal hyphens are accepted. Normalization and server-side checks remain enforced.
