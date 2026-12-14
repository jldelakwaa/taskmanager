# App flow improvements — December 14, 2026

The five approved recommendations are implemented. Task and project archive controls
are removed, and tables across pages and modals use the shared blue header theme.
Existing records and historical activity are preserved.

## Task loading and totals

- Initial payloads contain the current month, calendar padding, unfinished
  carryover and unscheduled tasks. Other months load when requested.
- Month responses are cached and merged with version/generation protection.
  A stale response cannot overwrite a saved task or revive outdated permissions.
- Overview metrics use the selected month. Project/member totals and completion
  retain their historical scope through server aggregates, without downloading
  every historical task. Aggregation excludes large descriptions/checklists.
- A 400-record historical fixture remains outside the initial month payload;
  opening its period retrieves those records on demand.

## Navigation and Overview

- Projects expand an inline task table with full history loaded on demand, optional month filtering, and shared task creation/details controls. Member totals open Table mode with stable IDs in URL filters.
- Filters survive reload and Back. Local query updates are synchronous and do
  not cause a server navigation per search/filter change.
- Overview has month navigation and Today, Overdue and Unassigned shortcuts.
- Dashboard Today's tasks includes work spanning today, not just tasks starting today.
- New tasks inherit a selected project/member context. Existing tasks preserve
  their own assignment/project, including None.

## Duplication

- The Duplicate task icon in Task details opens the existing Create task form.
- Rich notes, project, color, priority and checklist titles are copied.
- Status resets to To do; checklist IDs are new and checkmarks reset; dates reset
  to the current creation date. Users review the new dates and assignee before saving.
- Members can duplicate their own accessible tasks into tasks assigned to themselves;
  the assignee selector remains hidden. Original records are unchanged.

## Notifications

- The company header opens an in-app inbox with unread counts, paging and mark-read actions.
- New assignments and reschedules alert the recipient, excluding self-actions.
- Preferences can disable new alerts. Due-today/tomorrow reminders are opt-in.
- Unread checks run on focus and every minute while the app is visible. Due alerts
  are generated idempotently on inbox reads; no email/push service or background
  scheduler is required.
- Notifications are company/user scoped and filtered by current task access.
  Reassignment or deactivation prevents the former recipient from reading private tasks.
- Notification inserts share the task transaction and deduplicate by task/event.

## Other pages

- Projects, Team, Invitations, Platform companies and calendar day tables inherit
  shared branded headers with readable text and matching sticky columns.
- Task/project archive and restore actions and archive filters are absent. The
  historical archive flags/API remain compatible with existing data and reports.
- Reports uses the shared worded date picker with its existing validation.
- Shared shadcn/Tailwind components, pending states, keyboard focus and role checks remain.

## Validation

- Lint, production build and 81 workspace/client/database tests passed.
- Full workspace, company, navigation, task-layout and improvements browser suites passed.
- Improvements cover the 400-record scope fixture, project/member URLs and Back,
  duplicate resets and original preservation, None-project preservation, notification
  opt-out/read/reminder behavior, and desktop/390px/320px layouts in both themes.
- Browser mutations use ephemeral databases, not hosted business records.
- Migration 013 adds notification tables and task-date indexes. Its dry run and
  apply verification compare existing task/member/project versions and activity counts.
- External email delivery, Google OAuth provider behavior and production-scale
  throughput are outside this change's validation scope.
