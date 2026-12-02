# Task Manager: build roadmap and application flow

Reviewed: 2026-12-02 (Asia/Manila). See [docs/MULTI-COMPANY.md](docs/MULTI-COMPANY.md) for the implemented company foundation, migration and platform administration. See [docs/READINESS.md](docs/READINESS.md) for deployment blockers. Older dated evidence below is historical.

This plan is based on the current source code, local checks, a read-only auth-schema check, and anonymous production checks. Checked boxes describe implemented foundations, not a completed production workflow. Unchecked boxes are proposed work. Keep this file updated as each phase is verified.

## 1. Goal and scope

Build a shared task manager for Coliconstruct first, with a public product website ready for future marketing.

- Stack: Next.js, Better Auth, PostgreSQL on Supabase, deployment on Vercel.
- Tasks: **To do**, **In progress**, **Done**, **On Hold**.
- Views: dashboard, board, table, calendar, and daily report per user.
- Administration: members and roles, projects, workspace settings.
- Branding: company logo, white/blue palette, light/dark appearance, responsive layouts.
- Start with one company workspace. Prepare workspace ownership in the schema; add customer self-service and billing after the company pilot.

**Current stage:** connected workspace with account approval, task/admin screens, daily reporting, deadline visibility, and task archive/restore. The configured Supabase database has all migrations and an active administrator. The recorded Vercel deployment still reports incomplete workspace configuration. Recovery/verification code is implemented; email delivery is deliberately pending until a sender domain is available.

Development update (2026-10-29): authenticated screens now read/write the shared `/api/workspace` APIs. Database membership controls page/API access; public demo storage stays isolated. Full-stack tests cover real browser sessions and two users against ephemeral PostgreSQL. See [WORKSPACE-BACKEND.md](docs/WORKSPACE-BACKEND.md) for setup, actual permissions, API contract, and remaining work. No business migration has been applied to production by this work.

Development validation: production build, lint, TypeScript, seed tests, and embedded PostgreSQL integration tests passed. Runtime checks verified anonymous API rejection, the unconfigured-production guard, and separate preview storage. Next.js/ESLint configuration were patched to 16.4.1 after dependency advisories; the production dependency audit reports no known vulnerabilities. These checks do not replace hosted authenticated or independent-connection concurrency tests.

## 2. What exists today

| Area | Current implementation | Still needed |
| --- | --- | --- |
| Public website | Home page, product preview, feature/workflow/FAQ content, sticky shrinking navigation, theme toggle | Final launch copy, genuine contact flow, public release details |
| Authentication | Email/password, optional Google, database sessions/rate limits, recovery/verification code, company account approval | Hosted account/Google checks; configure sender domain and email delivery |
| Admin bootstrap | Auth seed plus database membership initialization; explicit existing-account handling | Choose real admin and verify hosted access |
| Dashboard | Authorized shared summary, board, daily agenda, progress, overdue/due-today shortcuts and deadline filters | Larger-dataset aggregation tuning |
| Tasks | Database-backed editing/status, board/table, filters, conflicts, history, confirmed archive/restore | General filter URL persistence |
| Calendar | Shared scheduled tasks, timezone-aware intervals, selected date passed to reports | Day/week time-grid views and calendar rescheduling |
| Reports | Separate daily activity and planned tasks; date/actor/project filters, historical snapshots, status summaries, URL persistence | Narrative updates, export/printing if needed |
| Team | Real membership directory; counts limited to visible tasks; emails restricted to admins | Invitations and richer member profiles |
| Admin users | Add registered accounts, real roles, deactivate/reactivate, session revocation | Invitation delivery/acceptance |
| Admin projects | Database create/rename/archive/restore, stable references | Project-specific Manager scope if required |
| Settings | Shared workspace settings, browser-local saved appearance | Additional per-user preferences as needed |
| Hosting | Production domain: `https://taskmanager-alpha-sable.vercel.app` | Authenticated end-to-end checks, operational checks before company rollout |

Existing routes: `/`, `/preview`, `/sign-in`, `/sign-up`, `/dashboard`, `/tasks`, `/calendar`, `/reports`, `/team`, `/settings`, `/admin`, `/admin/users`, `/admin/projects`, `/admin/settings`.

## 3. Findings to address first

1. **Shared storage is connected.** Private screens use PostgreSQL APIs with real IDs, versions, loading/empty/error states, and manual/focus refresh. Browser samples are not imported.
2. **Preview isolation is implemented.** Public sample data stays in separate browser storage. Authenticated records never depend on it.
3. **Database roles control real access.** Private pages and APIs check active membership. `ADMIN_USER_IDS` is obsolete for authorization; sample roles do not grant access.
4. **Report navigation and URL filters are implemented.** Calendar days open planned tasks; activity date/user/project/view filters survive reload and shared links. General task search/view persistence can be extended later.
5. **Historical reporting and the task history panel are implemented.** Activity uses recorded event snapshots and actors; planned tasks remain explicitly labeled as current schedule/status. See [DAILY-REPORTS.md](docs/DAILY-REPORTS.md) for access and counting rules.
6. **Membership admission is enforced.** Public signup does not grant company access. Admins currently add registered users explicitly; invitation acceptance/delivery remains future work.
7. **The production configuration guard is now implemented.** With auth configuration missing, private pages show a setup message instead of granting demo admin access. Public `/preview` remains available.

## 4. Build order

Follow the phases in order. Complete each exit check before calling that phase finished.

### Phase 1 — Finish authentication and bootstrap admin

- [ ] Choose the first administrator's email and set `ADMIN_SEED_EMAIL` locally.
- [ ] Run `pnpm auth:seed-admin`; use `--existing-user` only when deliberately promoting an existing account. Preserve existing passwords.
- [ ] Initialize production database Admin membership with the seed/init command after applying migrations. Ensure Vercel uses the same `WORKSPACE_ID`; `ADMIN_USER_IDS` no longer grants access.
- [ ] Confirm production `DATABASE_URL`, `BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL`; use the stable production origin for the auth URL.
- [ ] Complete signup/login, incorrect password, refresh, sign-out, expired-session, and admin/non-admin access checks with controlled accounts.
- [ ] Configure Google OAuth credentials and exact production `/api/auth/callback/google` redirect URI; test successful and cancelled consent.
- [x] Add recovery/verification UI, optional email transport, expiring reset links, replay rejection, and session revocation. Keep automatic account linking disabled.
- [ ] Configure verified sender domain and email credentials; verify real inbox delivery. Deliberately pending at the user's request.
- [x] Add a production configuration guard for private routes while keeping `/preview` explicitly public and isolated.

**Exit check:** the chosen admin can sign in and open `/admin`; a normal member cannot. Signed-out users cannot open private pages. Missing production configuration does not grant workspace access.

### Phase 2 — Create the business database and permission model

- [x] Write versioned application migrations separate from Better Auth's migrations; select one migration/query workflow and document it.
- [x] Implement company workspace initialization plus memberships, projects, tasks, and activity tables with foreign keys/constraints. Production initialization remains a release step.
- [x] Link memberships to Better Auth user IDs with active state, separate from login identity. Invitation state/acceptance is still future work.
- [x] Bootstrap initial membership through trusted CLI commands; database roles now replace the transitional environment allowlist for authorization.
- [x] Add server-side workspace/role checks to every read and mutation. Derive the user from the session; never trust a client-submitted role or workspace ID.
- [x] Use transactions for task changes plus activity events. Add an update version to reject conflicting edits rather than silently overwriting another user's work.
- [x] Add indexes for workspace, assignee, project, status, scheduling, and daily activity queries; paginate lists.
- [ ] Keep production and development/test data separate. Seed only explicitly selected environments; start the real company task list empty.

**Exit check:** a member can access only their workspace's allowed records, including direct requests with altered IDs. Schema changes apply reproducibly to a clean development database.

### Phase 3 — Connect real administration

- [x] Finish registered-account onboarding: pending-account lists, approval, roles, and refreshed access are connected and browser-tested.
- [ ] Add invitation delivery/acceptance if the pilot needs it.
- [x] Deactivation must block workspace reads/writes and revoke applicable sessions; keep historic assignments and audit records.
- [x] Prevent removal/deactivation/demotion of the last active administrator on the server, including concurrent requests.
- [x] Replace project names on tasks with stable project IDs. Allow authorized project renaming without breaking task references.
- [x] Persist project create/edit/archive/restore and workspace name, timezone, description, and calendar week start.
- [x] Reject assignments to inactive members and archived projects while preserving existing references.
- [x] Record actor, timestamp, and action for role, membership, project, and workspace changes.

**Exit check:** an admin's change appears for a second signed-in user after refresh; editing browser storage cannot grant access or change shared settings.

### Phase 4 — Connect real tasks and dashboard

- [x] Replace the authenticated task provider with server queries/mutations. Leave `/preview` on separate sample-only storage.
- [x] Support title, description, project, assignee, status, priority, due date, optional scheduled start/end, and all-day tasks.
- [x] Validate lengths, dates, enum values, member/project ownership, and permissions on the server.
- [x] Write activity for creation, edits, reassignment, rescheduling, status changes, and archive/restore.
- [x] Add completion timestamp and reopen behavior; retain previous completion events in history.
- [x] Make board and table operate on the same records and apply the same filters. Handle failed saves and stale edits clearly.
- [x] Build dashboard counts, today's agenda, overdue work, and team progress from authorized records.
- [x] Support task archive/restore with a clear confirmation flow; avoid permanent deletion in normal use.
- [x] Add empty, loading, error, and retry states. Real workspaces must not silently fall back to sample tasks.

**Exit check:** two authorized users see the same task across dashboard, board, table, and calendar after refresh. Rejected changes do not appear saved. Other workspaces' data stays inaccessible.

### Phase 5 — Finish calendar and scheduling

- [x] Separate a task's due date from its scheduled work interval. Store timed instants consistently and render them in the workspace timezone; keep all-day dates as dates.
- [ ] Complete URL persistence for all filters. Calendar → report already preserves its selected date; user/search/view filters still need extension.
- [ ] Add month, week, and day views with a readable time grid, overlap handling, all-day rows, and Today/date navigation.
- [ ] Add quick creation and rescheduling from the calendar, with server permission checks and conflict feedback.
- [ ] Confirm timezone boundaries, midnight, multi-day tasks, week-start preference, and narrow-screen usability.

**Exit check:** selecting any calendar day opens that exact day's report. Timed tasks and all-day tasks display on the intended dates across views.

Google Calendar synchronization is optional later work; the app's own calendar does not require it.

### Phase 6 — Build useful daily reports

- [x] Keep two clearly labeled results: **Planned for this day** and **Activity on this day**.
- [x] Filter by date and user; add project filtering and apply member/manager report permissions.
- [x] Derive completions, status changes, and reassignment from timestamped activity rather than today's task values.
- [ ] Add per-task daily work updates if the company needs narrative accomplishments or blockers; identify the author separately from the current assignee.
- [x] Define and label reporting rules for reopened tasks, reassignment, late completion, and archived tasks. Attribute work to the actor/assignee at the relevant time.
- [ ] Add CSV export; add a printable daily report if required for company use.

**Exit check:** moving or editing a task tomorrow does not rewrite yesterday's recorded activity. A report for a selected user/day matches the underlying events.

### Phase 7 — Company pilot and production readiness

- [ ] Run a pilot with an admin and at least two members on separate devices/browsers.
- [ ] Test full flows: invite → join → assign → schedule → update → complete → report, including holds, reopen, deactivation, and archived projects.
- [ ] Test forged direct requests, cross-workspace IDs, stale edits, simultaneous last-admin changes, and expired sessions.
- [ ] Verify desktop/mobile layouts, keyboard operation, dialogs, readable contrast, and both themes with real data and empty states.
- [ ] Set up a documented database backup and restore procedure, migration rollback/recovery approach, error logging without secrets, and an availability check.
- [ ] Confirm that hosting plans permit the intended commercial use; set usage alerts and document ownership/access for Vercel, Supabase, domain, and email service.
- [x] Add GitHub Actions checks for lint, TypeScript, integration tests, build, and isolated browser workflows. Remote workflow execution remains to be verified after push.
- [ ] Update setup/deployment documentation and deploy the reviewed commit. Keep database changes and environment changes coordinated.

**Exit check:** the company can complete a normal workday without sample data, browser-only records, manual database edits, or unexpected permission gaps.

### Phase 8 — Prepare the public product launch

- [ ] Decide the customer model and verify multi-workspace isolation before accepting external organizations.
- [ ] Add workspace onboarding, ownership transfer, invite acceptance, account recovery, and data export/offboarding.
- [ ] Finalize product positioning, accurate screenshots, service/contact page, support channel, privacy policy, and terms.
- [ ] Decide plans/pricing and billing only after measuring actual usage and support needs.
- [ ] Add realtime updates if the pilot shows users need immediate shared-board updates; retain server authorization for any subscriptions.
- [ ] Consider notifications, reminders, recurring tasks, comments, attachments, subtasks, and integrations based on pilot feedback.

**Exit check:** a new customer can onboard, invite their team, use the app, obtain support, and leave/export data without seeing company-internal information.

## 5. Proposed database records

These are design targets, not tables that already exist. Keep Better Auth's identity/session tables managed by Better Auth.

| Record | Main fields/purpose |
| --- | --- |
| Workspace | ID, name, description, timezone, week start |
| Workspace membership | Workspace ID, auth user ID, Admin/Manager/Member, active state; unique workspace/user pair |
| Invitation | Workspace, invited email, proposed role, hashed token, expiry, accepted/revoked state |
| Project | ID, workspace ID, name, description, archive timestamp |
| Task | ID, workspace/project/assignee, title/description, status/priority, due date, scheduled interval/all-day date, completion/archive timestamps, creator, version |
| Task activity | Task/workspace, actor, event type, before/after values, timestamp; append-only history |
| Daily work update | Task/workspace, author, work date, accomplishment/blocker text, timestamps; add when narrative reporting is confirmed |
| Audit event | Workspace, actor, membership/project/settings action, target, timestamp |

Use database-enforced uniqueness where needed; a client-side duplicate check alone does not prevent simultaneous duplicates. Preserve references when members are deactivated or projects archived.

## 6. Proposed permissions to confirm before Phase 2

| Action | Admin | Manager | Member |
| --- | --- | --- | --- |
| Manage workspace, roles, invitations | Yes | No | No |
| Manage projects | Yes | Within assigned scope | No |
| Assign/reassign tasks | Yes | Within assigned scope | No by default |
| Update task progress | Yes | Within assigned scope | Own assigned tasks |
| View reports | Workspace | Assigned team/projects | Own activity |

This is a suggested starting policy. Confirm whether members should see all company tasks and whether they may create personal tasks. Define manager scope explicitly. Enforce the final policy on the server, not only in menus.

## 7. Application flow

```mermaid
flowchart TD
  Visitor[Public home page] --> Preview[Isolated sample preview]
  Visitor --> Login[Email/password or Google sign-in]
  Login --> Session{Valid session?}
  Session -- No --> Login
  Session -- Yes --> Membership{Active workspace membership?}
  Membership -- No --> Invite[Accept valid invitation or request access]
  Invite --> Membership
  Membership -- Yes --> Dashboard[Workspace dashboard]
  Dashboard --> Tasks[Shared tasks: board / table / calendar]
  Tasks --> Update[Authorized task change]
  Update --> Persist[Transaction: task plus activity history]
  Persist --> Tasks
  Persist --> Reports[Daily plan and activity reports]
  Dashboard --> Role{Administrator?}
  Role -- Yes --> Admin[Members / projects / workspace settings]
```

Recommended task lifecycle: **To do → In progress → Done**. Allow **On Hold** from unfinished states and resume to To do/In progress; capture a hold reason when useful. Reopening Done must record a new event and update current completion state without erasing the earlier completion history. Apply assignment and status permissions to every transition.

## 8. Review evidence and limits

- `pnpm lint`: passed during this review.
- `pnpm exec tsc --noEmit`: passed during this review.
- `node --test scripts/seed-admin.test.mjs`: all 5 tests passed; these use test doubles and temporary local files, not real account creation.
- `pnpm auth:check`: connected and reported zero tables to create/update. It also emitted a PostgreSQL SSL compatibility notice and a Better Auth `rateLimit.lastRequest` type warning; investigate compatibility before upgrading dependencies and exercise real rate-limit behavior during auth tests.
- Anonymous production check: home and sign-in load; dashboard and admin redirect to sign-in; Google button remains disabled; no browser runtime errors observed on those pages.
- No new production accounts were created, no schema changes applied, and no credentials inspected or copied into this document. Admin seed execution and authenticated production flows remain unverified.
- Subsequent connected-screen development passed the production build plus isolated browser-to-database tests with two users, save/read failure recovery, stale drafts, unscheduled tasks, mobile dark mode, and session revocation. Hosted production and independent-connection validation remain pending.

## 9. Next work session

1. Add task archive/restore controls and improve calendar day/week views.
2. Decide whether narrative work updates, report export/printing, and project-specific Manager scope are needed.
3. Before company rollout, apply reviewed hosted migrations, initialize real membership, and verify with independent PostgreSQL connections and two devices. Account provisioning can remain deferred while developing against the isolated test harness.

Keep cosmetic enhancements and optional integrations behind the shared-data work. The first company-ready milestone is: **two people can sign in, work on the same authorized tasks, and retrieve accurate daily reports from different devices.**
