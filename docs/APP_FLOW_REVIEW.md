# App flow review — December 14, 2026

This review covers the production build using isolated test companies and accounts.
Recommendations below are proposals; the only product change in this pass removes
the calendar's holiday information icon and its “Holiday types and sources” modal.
Individual holidays still open their details. Combined refresh and automatic
holiday updates stay available.

## Flow coverage

| Flow | Scope |
| --- | --- |
| Account entry | Sign-in, signup with company code, verification, recovery, initial password change, pending access |
| Companies | Company chooser, invitations, approval, company switching, company-specific roles, admin handover |
| Projects and team | Create/edit/archive/restore projects; members, access requests, invitations and deactivation |
| Tasks | Optional project, own-task creation, assignment permissions, rich notes, color, priority, checklists and completion |
| Scheduling | Table and Daily date bubbles, Calendar drag/drop and drag back, multi-day work, day details and timeline creation |
| Reporting | Planned work vs recorded activity, actor/project/date filtering, task history, historical attribution after reassignment |
| Reliability | Failed saves retain drafts, stale versions require explicit recovery, inactive accounts lose access, company isolation |
| Interface | Navigation, header/settings/account links, light/dark themes, desktop and narrow mobile layouts |

## Recommended next work

### 1. Load tasks by the period being viewed

**Current behavior:** [readWorkspaceSnapshot](../lib/workspace-store.mjs) aggregates
all non-archived tasks visible to the user. [WorkspaceHome](../components/workspace-home.tsx)
then applies its monthly filter in the browser. Hiding older work does not reduce
the initial task payload.

**Proposal:** Load the visible month plus unfinished carryover, fetch other months
on demand, and keep overview totals as server aggregates. Preserve unscheduled
work, tasks crossing month boundaries, role scope, task versions and historical
reports. This is a scaling concern found in the code; no large-data benchmark was
performed in this review.

### 2. Open a project's or member's tasks directly

**Current behavior:** [ProjectsPanel](../components/projects-panel.tsx) shows task
counts and completion, but its actions only edit or archive/restore the project.
[TeamPanel](../components/team-panel.tsx) shows assigned-task totals without a link
to those tasks. The task page's project/assignee filters are local component state.

**Proposal:** Make the counts open Table mode with the project or member already
selected. Use stable IDs and URL parameters so refresh, Back and copied links
retain the selection. Keep permission checks on the server.

### 3. Make Overview show the work that needs attention

**Current behavior:** [AdminOverview](../components/dashboard-overview.tsx) shows
all-time task totals. The separate dashboard's “Today's tasks” helper matches only
a task's start date, so work that began earlier and continues today is omitted.
Team totals also mix completed historical work with current assignments.

**Proposal:** Add a current-month selector and compact Today, Overdue and Unassigned
shortcuts. Include multi-day work using the existing `plannedOnDate` helper. Open
the relevant task list when a count is selected.

### 4. Duplicate a task

**Current behavior:** Each task is created manually; there is no duplicate action.

**Proposal:** Open Create task with an existing task's description, project,
priority, color and checklist titles. Reset completed state/checkmarks and let the
user choose the new dates and assignee before saving. Reuse the existing create
modal and permissions.

### 5. Add a small in-app notification inbox

**Current behavior:** Activity history exists, but there is no notification inbox
for new assignments, changed schedules or approaching end dates.

**Proposal:** Start with assignment and reschedule notifications, unread counts and
links to the affected task. Add configurable due reminders after those work well.
Deduplicate events, respect company membership and avoid exposing other users'
tasks.

## Smaller consistency follow-ups

- Reports still uses a numeric native date field; align it with the worded date
  controls used by task views.
- Public preview still blocks archiving its last active project, although projects
  are optional for tasks. This guard is preview-only; hosted projects are unaffected.

## Verification

Passed for this change:

- `pnpm lint` and `pnpm build`.
- `pnpm test:workspace-ui`: task/project/team/report/auth flows, error recovery,
  role enforcement, individual holiday details and absence of the removed icon/modal.
- `pnpm test:companies-ui`: two-company isolation, signup/approval/invitations,
  password setup and atomic Company Admin handover.
- `pnpm test:navigation-ui`: admin/member/platform navigation, settings/sign-out,
  and page containment in both themes at 1280px, 390px and 320px.

The navigation check now waits for the menu's asynchronous focus restoration
before checking the focused trigger. No product navigation change was needed.
Browser suites use ephemeral databases and never alter hosted business records.
Live verification is limited to the public preview and the deployed calendar change.
External email delivery, Google OAuth provider behavior and large-data performance
were not exercised in this review.
