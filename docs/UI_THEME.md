# Coliconstruct UI theme

This is the required UI direction for this repository, including future sessions.
Use shadcn/ui with Tailwind CSS v4 for every new interface and progressively
migrate existing interfaces when editing them.

## Source of truth

Keep normal text at a contrast ratio of at least 4.5 to 1 across shared surfaces. Run `node --test scripts/theme-contrast.test.mjs` when changing theme colors. Primary buttons and linked badges use the opaque primary hover color. Use brand tabs for page views, ContentLoading for lists and LoadingIndicator for inline waits. Use “Search” followed by the item type in list placeholders. On phones the signed-in name sits below the page title inside the fixed-height header.

- `app/ui-theme.css`: semantic light/dark colors and radii.
- `components.json`: shadcn registry configuration (New York, Lucide, TypeScript).
- `components/ui/`: shared shadcn components owned by this project.
- `lib/utils.ts`: shared `cn` class merger.
- `components/form-dialog.tsx`: reusable form modal with save protection and focus restoration.
- `components/form-field.tsx`: shared labels and help text associated with real form controls.
- `components/projects-panel.tsx` and `ProjectDialog` in
  `components/admin-workspace.tsx`: the first migrated page and form.
- `components/task-views.tsx`: task filters, daily, table, and calendar using
  shared controls and the existing workspace save/navigation handlers.
- `components/workspace-shell.tsx`: persistent desktop navigation, mobile Sheet,
  header search, account links, skip link, and workspace content layout.
- `components/status-screen.tsx` and `components/loading-state.tsx`: shared access/error
  composition, live loading indicators, and semantic skeletons.
- `components/dashboard-overview.tsx`: shared summaries, administration shortcuts,
  today's work, and team progress.

Use `pnpm dlx shadcn@latest add <component>` to add components as needed.
Review generated changes, use the shared `cn` import, and preserve documented
local customizations. Do not run an initializer over the existing theme.

## Visual rules

- Keep the Coliconstruct logo, Geist font, blue primary color, and Lucide icons.
- Use semantic classes (`bg-card`, `text-foreground`, `text-muted-foreground`,
  `border-border`, `bg-primary`) instead of literal colors in page components.
- Normal body and control text: `text-sm` (14px). Secondary table metadata:
  `text-xs` (12px). Form inputs stay 16px on mobile to avoid focus zoom and
  use 14px on desktop. Do not shrink all controls to 10px.
- Standard buttons: `Button` with its default 36px height. Record actions:
  `variant="ghost" size="icon"`, 36px square, matching descriptive `aria-label`
  and `title`. Larger touch controls can use the shared 40px variant.
- Inputs: shared `Input`, 40px high; use `Label` and `Textarea`. Associate each
  label with its field. Modal submission buttons stay content width and retain text.
- Use `FormField` for label/help-text associations and `NativeSelect` for native
  dropdowns. Preserve real input/select names and validation attributes.
- Use `FormDialogFooter` for consistent content-width modal actions.
- Default spacing: 8px between a field and label, 16–20px between field groups,
  16px table cell padding, 24px dialog padding. Use the Tailwind spacing scale.
- Use shared `Table`, `Badge`, and `Progress`. Keep row actions together on
  the right. For wide mobile tables provide scroll guidance and keep actions visible.
- Use one page title. Toolbars contain search/filter controls and a primary
  action; they should not repeat the page heading.
- Use shared `Tabs` when migrating tabbed pages. Keep navigation labels readable.
- Borders are subtle, surfaces use rounded corners, and shadows are restrained.
  Extend a shared component variant for a recurring visual pattern.

## Theme and behavior

- The existing theme owner is `components/marketing-theme.tsx` with
  `html[data-theme="light" | "dark"]` and `coliconstruct-theme` storage.
  `app/layout.tsx` applies the preference before paint and mounts `ThemeSync`
  from that same owner for live updates on every route, including standalone
  access/error/loading screens. Tailwind's `dark` variant
  follows this same attribute. Do not add a second theme provider or storage key.
- Dialogs use `FormDialog` / shared Radix-backed `Dialog` components. Tokens
  live on the document so portaled content receives the correct theme.
- Block close, Escape, and outside dismissal during saves. Restore keyboard
  focus on close. Preserve failed/conflicting drafts and explicit reload actions.
- Preserve native validation and `components/form-validation.tsx`. Use real
  form controls and names. Do not add a form library solely for appearance.
- Keep pending/disabled states, accessible focus, readable confirmation choices,
  and confirmation before destructive actions.
- UI changes must preserve authorization, single-admin handover, records,
  numbering, task history, and API behavior.

## Migration status

Completed foundation:

- Reports: centered daily navigation, brand tabs, compact searchable user/project
  pickers, three summary cards and secondary status counts, expandable activity
  table and scheduled-task table. One refresh action per view preserves cached
  activity on transient failures. PDF exports retain filters and fetch every
  activity page; schedules are explicitly current records, not historical activity.

- Overview separates company-wide member/open-project counts from monthly workload
  (including earlier unfinished tasks). Status accents, overdue/upcoming task previews
  and a compact full-history project progress table reuse the current snapshot;
  project links open the matching project inline without loading every project.

- Project PDF: A4 landscape report with branded repeating headers, project summary,
  full-project WBS/checklist schedule, status-colored vector Gantt chart with adaptive
  date ticks, report-date marker, repeating column labels and numbered footers.
  Export includes all loaded project tasks regardless of table filters or selected view.

- Shared tokens, registry configuration, Button, Input, Textarea, Label, Table,
  Badge, Progress, Dialog, NativeSelect, Tabs, Avatar, Accordion, and Skeleton.
- Projects directory and create/edit project form.
- Mobile Projects table scroll guidance and fixed action column.
- Task and member editors, including schedules, member-only progress controls,
  draft/conflict handling and completion confirmation.
- Company creation, join request, company code editing, and company access
  confirmation modals. `AppDialog` now delegates to `FormDialog`.
- Task history dialog and shared activity feed presentation.
- Removed obsolete native-dialog and activity-feed CSS after their migration.
- Team tabs, searchable/filterable members table, invitations, and account access.
  Mobile member/invitation tables keep their action column visible.
- Member deactivation and invitation revocation use confirmation dialogs.
- Company ownership controls use shared fields/buttons and preserve atomic handover.
- Task table, filters and calendar navigation.
  Monthly and daily rows keep all actions visible on mobile.
- Task status selects and drag/drop preserve the same save and permission paths.
- Tasks and Projects have no archive/restore controls or archived-list filters.
  Preserve existing archived records and immutable history in storage.
- Calendar Today brings the current date into view. Deadline shortcuts clear
  the other filters so their results agree with their displayed counts.
- Removed obsolete task board/table/calendar CSS after migration.
- Report date/user/project controls, Activity/Planned tasks tabs, and planned-task cards.
  Report URL state, historical attribution, pagination, and member scope are preserved.
- Workspace header/navigation and desktop sidebar; mobile navigation uses Sheet
  with focus trapping, Escape dismissal, focus restoration, and resize cleanup.
- Administration/task overview summaries, navigation shortcuts, today's tasks,
  team progress, and shared sign-out/theme controls.
- Removed obsolete workspace navigation, dashboard, and report CSS.

- Company settings and account/password preferences, with native validation,
  independent password visibility, pending protection, and atomic owner handover preserved.
- Member directory and preferences use semantic cards and shared badges, progress, and inputs.
- Platform company table, company chooser/details/code controls, and management shell.
  Record actions are icon-only; pause/reactivation still require confirmation.
- Management mobile navigation uses Sheet with focus trapping, Escape dismissal,
  focus restoration, and resize cleanup; account actions use shared Buttons.
- Sign-in/up, password recovery/verification/setup, company joining and invitations.
  Authentication handlers, matching-password validation and routing are preserved.
- Removed obsolete auth, password, management, directory and preferences CSS.

- Public navigation, calls to action, interactive product preview controls, and
  FAQ Accordion use shared components; marketing composition remains intact.
- Marketing illustration colors use namespaced variables and semantic aliases,
  avoiding collisions with shared `--secondary` and `--muted` tokens.
- Access, connection failure, permission, and dashboard error screens share
  StatusScreen. Pending checks, sign-out disabling, retry and reset behavior remain intact.
- Loading indicators and Skeletons use shared semantic tokens and honor reduced motion.
- The existing theme owner now syncs the document from the app root, including
  cross-tab theme changes on standalone status/error/loading screens.
- Removed obsolete access/loading/workspace styles and legacy global control styles.

All control areas from the original audit are migrated. Continue using these
conventions for new screens and future visual refinements. Marketing composition
and brand assets retain their dedicated CSS. Do not mix legacy action/control
classes such as `primary-button`, `secondary-button`, `task-dialog`, `admin-table`,
or `project-card` into migrated components. Remove obsolete rules when their
last consumer is migrated. Update this checklist as areas are completed.

Local component customizations to preserve when updating registry components:

- Input is 40px high; Button icon actions are 36px square.
- NativeSelect fills its container, is 40px high, and uses 16px mobile text.
- Team uses controlled Tabs. Invitation/account panels mount only on their first
  visit and then remain mounted while hidden so drafts and filters survive switches. Preserve native keyboard navigation.
- Reports use shared Tabs; report date/user/project/view remain URL-driven.
- Workspace desktop navigation stays mounted across route changes. Mobile Sheet
  closes after selection or Escape and restores focus to its trigger. Do not add
  a second theme provider. Ctrl/Cmd+K falls back to the task-list search on phones.
- Table accepts `containerProps` for a focusable, labelled scroll region.
- Progress forwards `value` to its primitive for accessible progress values.
- Destructive Button/Badge use the semantic foreground in both themes.

## Workflow usability

- On Tasks, a Company Admin without active projects sees a visible explanation
  and Open Projects link. Task creation remains disabled until a project is active.
- An empty member task list explains that the Company Admin assigns work and
  identifies Refresh data as the way to check for new assignments.
- Member task details put Status first and focus it when opened. Save progress is
  the primary submission. Read-only details/schedule use the shared Accordion;
  history remains available. Admin task editing keeps its full form.
- Preserve draft status after a failed save, prevent dismissal while saving,
  and keep the existing server-enforced permission and activity history paths.
- Verify the admin-to-member handoff and these states at 320px as well as the
  usual desktop/390px sizes, in light and dark themes. UI-only audits send no writes;
  deliberate workflow mutations use the isolated suites' temporary databases.

## Task calendar holidays

- The first-task onboarding card for admins is removed. Projects are optional;
  keep member access explanations separate from task content.
- The calendar shows scheduled spans, excluding an exclusive midnight end date,
  and has a native month picker. Holiday visibility can include all dates,
  nationwide categories only, or no holidays.
- Philippine national baselines for 2026/2027 link to the annual proclamations;
  2026 Eid dates link to their separate proclamations. Future Eid estimates are
  explicitly tentative. Working days, non-working days, regional dates and
  observances must never be presented as equivalent.
- Office Holidays and Google public ICS feeds supply additional dates. Requests
  occur only in calendar view, are shared/cached per year, and check every 15
  minutes while visible. Manual refresh bypasses the upstream cache. This is
  periodic synchronization, not an instant government announcement service.
- Calendar holidays use one truncated line beside the date, with a +N count
  for additional entries. A shared, keyboard-accessible details dialog shows
  all names, types, coverage, tentative labels and source links.
  Regional feeds are not an exhaustive list of every city/province declaration.
- Source/network failures preserve official baseline dates or the last good
  client dates and show a visible warning. They must not block task interaction.
- Shade the Sunday header and Sunday cells using the actual date, independently
  of whether the week starts on Sunday or Monday. This is a scheduling guide.
- Confirmed nationwide non-working holidays tint the day: red for regular,
  amber for special. Sunday holidays use a stronger tint and a top border.
  Working holidays, observances, tentative dates and local-only holidays do
  not imply nationwide time off. Hide holidays removes holiday tints while
  keeping Sunday shading. Today's blue date marker remains independent.
- Holiday accents use semantic tokens in app/ui-theme.css and shared Badge.
  Task cards now use the shared status accents documented below.

### Tasks usability refinements

- Keep task search and Board/Table/Calendar controls visible. Advanced filters
  collapse behind a shared Button with expanded state and an active-filter count;
  Clear filters remains available when the panel is closed.
- Task cards retain neutral surfaces, with a small status accent: gray To do,
  blue In progress, green Done, amber On Hold. Shared Badge status variants and
  semantic success/warning tokens support both themes; retain text and icons.
- Emphasize task titles, visible assignee names and deadlines. Project and
  description remain secondary; status selectors and drag/drop stay available.
- Calendar opens as an Agenda on phones, with an explicit Month option.
  Agenda groups scheduled work and holidays by date within the selected month,
  includes unscheduled tasks, opens existing task dialogs, and offers report
  navigation as a labeled icon action. Desktop retains the month grid.

- Authenticated task views offer My tasks using the signed-in user ID, plus
  Unassigned for Company Admins. Shortcuts share the assignee filter, combine
  with other filters, and reset through Clear filters without additional reads.
- Tasks table separates Deadline from Scheduled date. Priority and Deadline
  headers toggle sort direction, expose aria-sort, and preserve record order in
  the data store. Missing deadlines stay last in both directions.

### Sticky Tasks controls and concise calendar copy

- On Tasks and Calendar, pin the workspace top bar, action toolbar and
  view/filter row. Shared PageHeading measures wrapped content so lower sticky
  controls never overlap it. Modal/navigation overlays remain above these rows.
- Keep advanced filters in the scrolling content. Opening Filters
  from the pinned row brings the fields into view; avoid tall pinned panels on
  phones. Keep search and refresh/+ Task together, with pending announcements
  available to assistive technology and a visible refresh spinner.
- Remove routine calendar usage instructions and the visible automatic-refresh
  timestamp. Keep source/type information behind the labeled info icon, retain
  refresh and loading announcements, and show actionable source/coverage errors.

### Concise labels across pages and dialogs

- Use one visible heading per context. Do not repeat a tab name as an extra
  visible heading, describe an obvious form action, or add empty metadata such
  as “No description.” Keep field labels, record identity, real values and errors.
- Remove repeated swipe/scroll paragraphs, decorative theme descriptions,
  selected-state prose and backend/storage explanations from ordinary workflows.
  Preserve labelled scroll regions, keyboard access and aria-pressed state.
- Reports/history expose timezone and count semantics through the shared
  Activity information dialog. Retain historical records and the existing filters.
- Company management shows the sole Company Admin once, rather than repeating
  the owner in an administrator list. Keep account requests, invited identity,
  expiry, password rules and consequential confirmations readable.
- Task/member/project/company forms retain native validation, pending protection
  and required instructions. Remove boilerplate around the fields; retain short
  guidance when a blank value, existing account or password affects behavior.
- Auth pages omit generic taglines and unavailable provider controls. Public
  marketing content, recovery results and actionable access/error states remain.

### Portal-aligned work views and modal layout

- Tasks defaults to Calendar. Table, Daily, Calendar and Board are direct choices
  in the same view selector.
- Table open at the current company month. Scheduled spans and due dates
  place tasks in a month. Unfinished task defaults on and retains
  earlier To do, In progress and On Hold work, including work without a deadline.
  Unscheduled tasks remain available. Completed older work stays in its month.
- Month/date navigation, view switches and filters do not mutate tasks. Keep
  current selections during saves and view changes. Deadline shortcuts return
  to the current month and switch Calendar to Table so all matches are visible.
- Daily uses the shared TasksTable grouped by assignee, with independent retained
  sorting. Admin Add task defaults to the selected date/person. Role permissions
  remain server enforced; members can update status and checklist completion only.
- Daily PDF exports load code/fonts on demand, preserve each person's table
  order, wrap long notes and paginate with repeated identity/headers and page
  numbers. Per-person and combined exports use the selected date/filters.
- Calendar offers Start dates, Duration and Deadlines. A drag opens confirmation
  before saving and retains loaded version, status and clock times. Scheduling
  shifts its existing duration; dragging a deadline only changes the due date.
  Task details remain the keyboard/touch alternative. Add actions use the day.
- Shared FormDialog fixes the blue header/X and footer; only its body scrolls.
  Portaled footer controls retain native form ownership, validation and disabled
  state. No generic Cancel/Close footer buttons; X/Escape dismiss when not saving.
  Preserve meaningful confirmations, draft failures and focus restoration.

## Verification

- All FormDialog headers use the primary blue background and its foreground
  token, including the close control. Keep the header/footer fixed.
- Task create/edit uses a wider shared dialog. Project defaults to None and is
  optional even when no projects exist. New tasks always start To do; Status is
  available in task details rather than creation.
- Task forms use Start date/End date in the date column and Start time/End time
  in the time column. One End date drives new schedules, all-day ranges and end-date
  summaries; there is no separate Due date input. Keep time/zone help in the End
  time information tooltip and accessible input description. Preserve historical
  date values on unrelated edits and keep member progress permissions unchanged.

- All workspace and management page titles belong in their top header, inline
  with the account name and Sign out. Keep one h1, accessible full titles when
  truncated, and compact account controls on phones. Actions stay in the content
  toolbar; task sticky offsets measure that toolbar rather than a second title.

- Tasks places the deadline counts at the left of one sticky toolbar, with compact
  search and refresh/+ Task actions at the right.
  Keep this row sticky; do not repeat search in the top bar and filter panel.
- Table, Board, Daily and Calendar share TaskDateNavigation: assignment shortcuts at the left,
  date/month picker centered, and Today plus optional export at the right. On phones the centered
  picker gets its own row. Calendar always shows all holidays and observances;
  adjacent-month cells use muted backgrounds and faded content.
- Both desktop sidebars show navigation/account icons by default, expand while
  hovered, and shrink on pointer exit. Keep expanded for keyboard focus; retain
  tooltips, active/focus states and the full mobile navigation sheet.
- Animate sidebar width over 300ms with ease-in-out. Clip horizontal content
  during the transition and respect the system reduced-motion preference.
- Keep desktop sidebar content at its full 232px layout width. Icons retain
  their positions and labels never reflow during resizing. Fade labels in over
  100ms after a 150ms opening delay; fade out immediately, then start collapsing
  after that 100ms fade completes. Mobile
  navigation stays fully visible, and reduced motion removes these effects.
- Calendar includes a filtered unfinished-task list for scheduling. Admins can
  drag tasks onto dates or back to the list to clear the schedule (only the due
  date in Deadlines mode). Confirm changes, preserve status/duration and version
  checks, and provide a Schedule action for keyboard/touch users.
- Keep Duration after assignment shortcuts on the left, the date picker centered,
  and Unfinished task immediately before Today on the right. Use the shared 36px
  control height and one row on desktop; allow wrapping on small screens. Unfinished task
  retains earlier unfinished work in Table and the Calendar task list.
- Subtasks are a task-owned checklist (50 items, 200 characters per title).
  Admins manage items; assigned members can update completion only. Drafts save
  with the parent form; inline checks use the same versioned save path. Include
  checklist changes in immutable history and PDF exports. Parent completion is
  explicit and asks for confirmation when unchecked items remain.

Run `pnpm lint`, `pnpm build`, and the relevant isolated browser suites
(`pnpm test:workspace-ui`, `pnpm test:companies-ui`) when migrating shared UI.
Inspect desktop/mobile screenshots in both themes, including long text, empty
states, modal focus, validation, failed saves, and disabled/pending controls.
Use the suites' temporary databases; do not write production data for a UI check.

- Form dialogs have borderless outer surfaces. Task forms use a 672px desktop
  width, searchable project picker with None, colored priority indicators, and
  an admin-only assignee control at the left of the fixed footer. Members can
  create tasks assigned to themselves; existing progress permissions remain.

- Priority uses the shared Radix Select, with red/blue/green circles in both
  trigger and menu. The footer pickers use visible, associated labels. Calendar cells open a day dialog with Table/Timeline tabs,
  date navigation, holiday details, task links, and date-prefilled creation.
  Timeline lanes separate overlaps and clip overnight work to the selected day.

- Task assignees use the shared searchable selection modal; the footer keeps
  the Assignee label above its picker. New task priority is Low.
- Task details omit archive and inline history. A history icon beside Close opens
  the existing read-only history modal on demand. Shared Button pending states
  show a spinner and action-specific status while task saves/reschedules run.
- Confirmed task mutation responses update the current list directly using the
  same mapper as initial load, without waiting for a full workspace reload.

- Task Table and Daily share a completion checkbox in the first column. Day
  dialog Table and Timeline offer the same completion action, with existing
  unfinished-subtask confirmation and save/permission handling. Its date input
  is removed; the header date and previous/next arrows provide navigation.
- The calendar side list shows only To do tasks. Dragging or scheduling To do
  work whose scheduled duration includes today changes it to In progress in
  the same confirmed save. Future dates, Done/On Hold work, and deadline-only
  changes preserve status.

- Dragging a calendar event back into the To do side list resets status to
  To do and clears its schedule after confirmation. Linked end dates clear
  with the schedule; historical independent deadlines and checklist state stay.

- Task modal metadata lives in the footer: compact rounded Assignee then
  Project picker buttons with person/folder icons, without dropdown chevrons.
  Use the compact FormField footer variant for visible Assignee and Project labels
  above the pickers in both creation and details. Keep the 32px buttons and 69px
  single-row footer, with 109px for the two-row admin creation layout below 380px.
  Admin task detail submission reads Save. Very narrow create forms allow the
  metadata row above the submit button so names remain readable.
- Calendar To do has an inline Add task shortcut. Month duration view renders
  multi-day tasks as one continuous bar per week, with continuation indicators
  across week boundaries. Bars share collision-free lanes with single-day work;
  dragging a bar preserves the grabbed date's position within its duration.

- Task colors use a shared seven-color palette with paired light/dark tokens.
  Color sits beside status/priority and colors calendar and queue cards.
- Task descriptions use a lazy-loaded Tiptap editor with shared toolbar buttons.
  Store a validated document alongside canonical plain text; render rich content
  through React without arbitrary HTML. Legacy notes and plain-text exports stay.
- Calendar mode fills the viewport, has a fixed compact page header, and
  omits the deadline/search/New task strip. All week rows fit; overflow tasks
  open through More. Mobile month columns fit the screen; To do opens in a modal.
- Dragging empty date cells creates a draft with normalized start/end dates.
  Existing task dragging still reschedules through confirmation.
- Birthday settings collect optional month/day, never year/age. Users control
  sharing on company calendars; snapshots expose shared birthdays only for active
  members of the selected company. Birthday items are separate from tasks.

- All workspace, management and account pages share the compact sticky AppHeader.
  Headers stay 48px tall without an expand control; the user name remains visible.
  Sticky toolbars use this same fixed header offset.
- The header Settings menu contains workspace settings (Company Admin only),
  account settings and sign out. Account settings also stays in the sidebar.
  Workspace settings is removed from sidebar navigation; direct routes retain permissions.
- Tasks opens in Calendar, with view buttons ordered Table, Daily, Calendar.
  Clicking the selected view preserves its filters. Table contains search
  and filters. Calendar retains project selection and clears hidden filters.
  Daily keeps its own controls. Assignment shortcuts remain.
  Table keeps + Task at the right of its search/refresh row. Omit the separate
  deadline-count and New task strip from every task view.

- Task modes share the same full-width page gutters and fixed-height view toolbar.
  Keep mode tabs in the same position; Table search, Refresh, Filters and + Task
  occupy a separate row, with Filters immediately before + Task. On phones the
  search field spans its own row so it remains usable.
- Shared shell tokens add logo-blue headers, pale-blue sidebars and blue-tinted
  toolbars in light mode, with matching dark surfaces. Keep content cards neutral
  and preserve readable text/focus states; use these tokens across all app pages.
- Task colors support existing named presets and validated six-digit hex values.
  The shared popover offers swatches, a native custom picker and hex entry.
  Custom event/card fills mix the selected color with the current theme surface
  and use the normal foreground for contrast. Preserve legacy preset values.

- Task start/end times use the shared TimePicker following shadcn's native time-input
  pattern, with minute precision and existing blank/all-day, validation, disabled and
  timezone behavior. Do not add a separate time-control implementation per modal.
- Day Timeline supports dragging empty space in 15-minute increments to create a
  timed draft, with reverse selection, edge scrolling and Escape cancellation.
  A single click defaults to one hour; midnight ends on the next date. Existing
  events and completion controls keep their normal actions. Touch scrolling stays
  native, and each hour label is a keyboard/touch shortcut for one-hour creation.

- Table and Daily use the same TaskTableCard surface. Date navigation and task
  shortcuts live above the cards in both modes; advanced filters stay above
  the card, and clearing filters uses the table action row. Keep Table combined
  sorting and Daily's assignee groups. Daily has one PDF action for the full date.
  Daily assignee names and + Task actions sit above their table cards on the page
  surface. Table date navigation comes before its search/filter/create toolbar.
- Lazy task descriptions load inside the modal's field-level boundary; day-dialog
  code loads inside a closable dialog boundary. Opening either must never replace
  the workspace with the route loading screen. Keep editor and PDF bundles lazy.

- Task modes use the shared PeriodPicker: month names are words in both month and
  daily fields (December 2026 / December 14, 2026), with matching width, arrows,
  keyboard/ISO entry and the native date/month chooser. Keep controls outside
  the table card; do not put Table shortcuts inside a differently padded header.
- Daily refresh lives beside its date/PDF controls, keeping the page header's
  user name and Settings action in the same position across task modes.

- Table and Daily use solid brand-blue headers and neutral rows. Keep status and
  priority edits compact and transparent; project bubbles sit beside task names
  and are omitted when no project is assigned. Creation shortcuts read + Task.
  Keep task rows compact with 8px vertical cell padding. A single Schedule column
  shows start/end date bubbles (including times when set), each opening the compact
  schedule popover. End dates retain overdue emphasis and sorting. Preserve role permissions,
  date/time validation, versioned saves, visible pending/error states and timezone.
  Calendar retains the task palette and quiet completed-event colors.
- Checklist editing uses shared success-ghost/destructive-ghost icon variants:
  green Add subtask (+), red Remove subtask (x), transparent backgrounds without
  borders, 36px hit areas, descriptive labels/tooltips, focus-on-add and pending/
  role protection.

- Calendar uses one refresh action for both workspace tasks and Philippine holidays.
  Keep loading/error status and automatic checks. Do not show a separate holiday
  types/source information icon or legend modal. Individual holiday details stay
  available from their calendar dates.

- Shared TableHeader uses the solid brand-blue surface on every page and modal,
  with readable white text, transparent row hover and matching sticky columns.
- Initial workspace payloads contain the current month/calendar padding,
  unfinished carryover and unscheduled work. Other periods load on demand inside
  the existing shell. Keep version/race protection and server role scope. Monthly
  overview metrics and lifetime project/member totals come from server aggregates.
- Member counts link to /tasks with stable IDs, month and Table mode.
  Project rows and task counts expand their own task table in place.
  Task filters live in URL parameters and survive refresh/Back. Native history
  updates avoid a server navigation on each filter/search change.
- Overview uses shared month navigation and Today/Overdue/Unassigned shortcuts.
  Multi-day work counts on every scheduled day, including dashboard Today.
- Duplicate is an icon action in Task details. It opens the existing create form
  with copied rich notes/project/priority/color and fresh unchecked checklist IDs.
  New task status stays To do; dates reset to the current creation date. Member
  copies are assigned to themselves and keep the assignee selector hidden.
- The company header includes an in-app notification inbox. New assignments and
  schedule changes notify their recipient except self-actions; preferences can
  disable alerts. Due-today/tomorrow reminders are opt-in. Check on app focus and
  every minute while visible; generate due alerts idempotently when reading the
  inbox. No background email/push service is involved. Notification reads and
  updates always recheck company membership and current task visibility.
- Reports uses the shared worded PeriodPicker with a keyboard-accessible native
  chooser and the existing date validation.

- Projects expands one project at a time using accessible name/chevron controls.
  Fetch all active tasks for that project on demand through the paginated,
  admin-only project filter; preserve company scope and record versions. Cache
  reopening and retry failures in place. Keep lifetime totals aligned with the
  full project history scope. Do not add a Month filter to Projects.
- Expanded projects use the same TasksTable, completion/checklist controls,
  status/priority/date editors and shared Task details/Create task modals as Tasks.
  + Task preselects the project. Task saves update the same records without leaving
  Projects. Bound the inner table's scroll area and keep its header visible.
- Projects keeps totals/progress visible beneath the name on mobile, rather than
  requiring horizontal scrolling to read project summaries. Task tables retain
  their own horizontal scroll and action column. Task creation/details preserve
  the expanded project and page position; no archive controls are restored.

Project task panels include local task-name search, status filtering (including On Hold),
and fixed numeric WBS ordering without a sort picker. Empty filtered
results offer Clear filters. The shared TasksTable projectContext variant omits the
redundant project badge and puts editable status/schedule beneath task names on mobile;
other task tables keep their existing layout.

Projects offers Table and lazily loaded Gantt views over the same full project history,
local search/status state and numeric WBS order and shared task details. Gantt uses actual inclusive start/end
dates, existing task colors, Fit/Days/Weeks/Months zoom, Today, and undated rows.
Calendar keeps My tasks and replaces Unassigned with the shared SearchPicker project
filter, including All projects. Keep this available on mobile, persist routed selection
in the project URL parameter, and filter both events and the To do list. Table/Daily
retain their existing assignment controls.

Project details adds optional manager (shared member picker), manual project status,
start/target finish, client and site. New projects default to Planning without a status field in creation. Edit retains manual
project status. New project tasks receive the next WBS number at save time.
Keep Phase and manual WBS fields out of task forms. Do not show
a construction-planning toggle; the legacy flag no longer gates these tools.
Do not convert checklist subtasks into scheduled child records or turn managers into
an authorization role. Preserve task/member/company permissions and optimistic versions.
Project summaries distinguish task completion from checklist completion and overdue
counts; task overdue days exclude Done and undated tasks. Project status never changes
automatically from task completion. PDF export is an icon action with loading/error
states, lazy PDF/font loading and full-project scope independent of visible filters.
Migration 014 is additive; preserve original records and immutable history.

Projects always uses numeric WBS order in Table, Gantt and PDF; do not show a
Default order/sort selector or priority/schedule sort buttons in the project panel.
Saved WBS values remain authoritative. Legacy blank values receive stable display-only
numbers based on task IDs while reserving saved WBS roots; use the full project list
before applying filters so displayed numbers do not change with search or status filtering.
Admins reorder tasks in the unfiltered project table using the grip, arrow keys,
Home or End. A move saves consecutive top-level numbers in a single transaction.
Keep historical phase data out of ordering, Gantt labels and PDF exports.
Checklist children display parent.index decimals (1.2.1) without becoming scheduled
records. Task details uses saved WBS, or full-project cached display numbers when available.
Project schedule cells append a value-only duration badge after the end date (e.g. 3d); Aging has its own column.
Duration is inclusive calendar days (midnight timed endings remain exclusive); aging
is overdue days and zero for Done tasks. Missing dates show a dash instead of invented values.

Full project caches survive same-company/user/role period and focus refreshes.
Keep cached rows visible while revalidating; reserve Loading project tasks for the
initial uncached load. Recent history is reused for 60 seconds on focus; changed
project task/completion counts or explicit refresh request immediate revalidation.
Workspace membership is still checked on every workspace refresh. Scope/role changes
clear privileged caches. Keep pagination, mutation generation guards and local retries.

Project table checklist rows are always visible (no disclosure or nested height cap).
Task, Daily and calendar day tables also show checklist items without a disclosure. Parent completion controls and
project row controls align to the top WBS/title line, including when children or
wrapped names increase row height. Aging stays separate from the schedule on mobile.

Task and checklist checkboxes update optimistically and use the shared per-task progress
queue, not the workspace-wide modal-save lock. Keep checkboxes usable while their own
or other progress requests are pending. Show a compact spinner in place of the checkbox while its own field is pending; retain
keyboard focus, accessible busy state and failure recovery. Keep other checkboxes usable. Coalesce rapid sibling checks for 100ms, serialize each task's
versions, and allow up to three different tasks in flight. Full task metadata, directory
and permission edits retain their existing save protections. Tasks with checklist children derive completion from those children; do not allow
manual completion while children remain unchecked. No page refresh is needed after successful checks.

Only confirmed responses update canonical records. Pending intents are separate overlays;
newer clicks must survive older responses. Failed writes revert to confirmed values and
show task-specific Retry/Discard actions without blocking other rows. Retry reloads the
latest row, then reapplies only the requested checkbox fields. A new click on a failed
task replaces previous unconfirmed intents. Scope changes clear queues; pending/failed
unsaved work prompts before browser unload. Workspace focus refresh waits while checks
are in flight. Progress-only API writes share the workspace lock and lock just their task
row; preserve live membership validation, version checks and atomic actor-attributed activity.

Parent tasks with checklist children show a quiet done/total counter in the completion
column instead of a checkbox, in Table/Daily/calendar day views. Standalone tasks keep
their checkbox. Checking the last child completes its parent atomically; unchecking a
child of a Done parent reopens it (In progress if other children remain done, otherwise
To do). Partial work preserves an existing unfinished status or On Hold. Use the same
checklist-status helper for optimistic UI, form drafts, preview storage and server writes.
The server enforces this on edits; never rewrite historical records merely on read.
Save checkbox changes with a compact inline spinner and no layout shifts. Retain
immediate optimistic feedback, batched background saves, aria-busy, Retry/Discard,
version checks, role scope and atomic actor-attributed parent/child activity snapshots.

Task details open immediately during background checkbox saves and show the optimistic
checks. Further metadata edits queue behind that task's progress and reapply only the
fields explicitly edited, retaining later checkbox changes. Only locally confirmed version
transitions may rebase a draft; other users' changes retain conflict protection. Keep Save's
pending state local while queued. Real checkbox failures offer Retry/Discard inside the
open dialog as well as on the page; never show a waiting error for a healthy pending save.

Pending checkbox intents persist synchronously in device storage, scoped by company,
account and role. Each live tab owns a journal using a Web Lock; recovery must never
replay another active tab's pending work. Reopen/reconnect reads the latest authorized
task first, merges only the requested checkbox fields, and clears stored intents only
after confirmation or explicit discard. Unknown outcomes reconcile without duplicate
writes. Conflicts, removed children and permission failures require review; retry only
transient failures automatically. Limit recovery reads and writes to three at a time,
use 20-second request timeouts, and retry transient failures every 15 seconds while online.
Keep connection feedback in the header; show device-storage failures honestly.

Task editor values only live in the open form. Preserve inputs while retrying a failed
save. Closing the form abandons changes. Offline progress recovery for checkboxes stays
independent of task forms.

Refresh data uses an icon-only ghost button, including in the page header; retain its
accessible label, tooltip, disabled state and spinning icon while refreshing. Project
creation reads “+ Project”. Project task filters use the shared task status icons, while
the duplicate task/checklist progress text is omitted from the expanded project panel.

Keep Table, Daily and Calendar date pickers centered at the same position and size:
40px high with a 208px input and a fixed navigation frame. Side controls wrap without
shrinking or vertically shifting the picker. On mobile, dates occupy the first row and
secondary controls follow. Task table subtasks remain visible by default.

Rich text editable-state initialization must not emit content updates.

Project creation uses the shared rich-text editor and client picker with saved site details.
Only the name is required. Display saved contact information below the client and allow switching between saved sites.
Site address uses the shared full-width textarea; preserve line breaks when saving and
viewing it. Existing project statuses and legacy construction flags are preserved on
normal edits; enabling planning tools never requires a bulk data rewrite. Show phase
group headings and filters only when phases actually exist, avoiding empty “No phase”
headings on projects that do not use phases. Generated .artifacts diagnostics are not
application source and stay excluded from TypeScript and ESLint checks.

Team uses the shared Tabs brand variant with a blue active tab and card variant panels.
Tab labels remain readable at 320px; icons appear where space permits. Account access
uses the short visible label Access on mobile while retaining its full accessible name. Keep keyboard
navigation, deep links and retained panel state. Unvisited Invitations/Account access
panels must not fetch data. Members and Account access searches use a 256px desktop
width, shrinking on mobile; group compact filters beside search and keep the primary
action at the right. Stack filters below 380px rather than clipping their labels. Members filter locally by access role and active/inactive status.

The + Invitation shortcut opens FormDialog with the shared colored fixed header and footer.
Only invited email is entered; access remains Member and expiry remains seven days.
Keep native email validation, failed/cancelled email drafts, pending state and guarded
close/Escape while creating. On success, show the read-only link in an Invitation created
modal with an icon-only Copy action and Done. Retain View latest invitation for copying
again during the session. The app creates a link for the administrator to share; do not
imply an email was sent. A failed list refresh after successful creation must preserve
the generated link and must never invite the person twice through an automatic retry.

### Account creation and sign-in

Show Google and email recovery options according to the running server configuration.
When email is unavailable, explain the approval limitation before password signup.
Keep company codes and invitation context through sign-in and recovery. Invitation
tokens stay in the original tab and never appear in authentication query parameters.

### Mobile task rows and account settings

Below 768 px, monthly and daily task rows stack assignee, status, priority and
schedule under the task name. Keep the completion and edit actions within reach
and retain the header sort controls. The schedule editor stays within the viewport
when a failed save adds a warning above the task.

Personal preferences live at `/account`. The old `/settings` link redirects there.
Keep profile, birthday, appearance and password settings available independently
of company selection. Show the selected company's time zone and in-app alert
preferences together, with the same controls as the inbox. Company administration
remains under `/admin/settings`.

### Creation buttons

Use the shared `CreateButton` from `components/ui/create-button.tsx` for shortcuts
that open a creation form. Use the default blue primary button with a single
Plus icon and a noun (Task, Project, Member, Invitation or Company). Table,
Daily, the calendar day dialog and expanded projects use + Task.
Keep compact calendar cells and project row actions icon-only with matching
accessible names and tooltips. Form submissions retain verb labels such as
Create task. Keep secondary controls, checklist editing and destructive actions
in their existing semantic variants.

## Field dispatch

Manpower & Vehicles uses Team’s blue brand tabs and card panels, form controls, icon actions,
creation shortcuts and dialogs. Worker, Vehicle and Client shortcuts use the
same blue CreateButton as Task. Use the shared Switch for Can drive, Available only and edit-only Active. New records start active. Keep Position and Vehicle type free-form with case-insensitive suggestions. Keep manual time blocks separate from task
bookings. Always include readable times and status alongside the timeline.

Dispatch expands inside the task dialog body. Assignee and Project stay
in the fixed footer with their labels. The assignee owns progress, while crew
and driver selections refer to directory records. Members see the dispatch
summary on assigned tasks. Company Admins manage records and scheduling in Manpower & Vehicles. Clients has its own page.
Project rows show the client and project dates beside the name with wrapping and spacing.
Project and dispatch pickers show a loading status while fetching clients. The project form retains existing site addresses until the user changes the client or site.
Place Project manager on the left of the fixed footer and Save project on the right.
Use labeled bullets for Site address, Contact person and Phone in project and dispatch summaries.

Manpower & Vehicles uses shared tables for availability and daily deployment. On narrow
screens, stack details beneath each name and keep the action buttons reachable. Align
Show inactive and Available only, in that order, with the tabs where space permits.
Place the compact date and time filters on the left and search above the create
actions on the right. Worker Skills uses the shared rich-text editor and viewer.
Create tasks from Tasks. The worker form uses the footer member picker and places Can
drive next to Position. Dispatch and project client selection use searchable dialogs.

The task creation header places Additional settings immediately before Close.
Repeatable settings take effect on Apply. Worker, driver and vehicle pickers
support multiple selections with search, Apply and cancel. Busy assignments
can be removed but cannot be added. Projects and dispatch share the Client
picker and Add client shortcut. Saving a new client leaves the parent form open.

Dispatch shows saved site and contact information as bullets beneath the client picker.
Workers, Drivers and Vehicles each have a card with a vertical list. Keep the three
cards in one row on wider screens and stack them on phones. Display existing worker
roles as text and use the card header actions to change assignments.

The task schedule uses a single range picker beside Start time and End time.
Use this day selects a single day. Due only sets a deadline for untimed tasks.
Dispatch matches the Subtasks heading size and uses an outlined client picker.

FormField marks required editable controls with a red asterisk. Use RequiredMark for
standalone labels and update conditional markers with the form requirements. Keep
the first date highlighted in the range picker while the user chooses an end date.

Subtask grips reorder only direct siblings in their parent checklist. Dropping outside
that list cancels. Table changes save immediately. In task forms the order is part
of the edit and saves with the task. Members retain progress-only access.

Project rows keep their expansion controls. The eye action opens a dedicated project
page with a shared task search, Table and Gantt stacked vertically. Keep the directory
description compact and display its rich formatting on the dedicated page.
While dragging, show a floating preview beside the pointer. Table moves update the
visible order immediately, show a spinner in the grip and revert on save failure.

On the dedicated project page, group the name and rich description above labeled
client, site and date details. Fit uses the full available Gantt table width without
horizontal scrolling. Keep the other zoom levels horizontally scrollable.

Client creation uses a single multiline site address, contact person and phone number.
Group Philippine mobile numbers as the user types. Keep landlines editable and preserve
all sites when editing older clients. Use the same form for project and dispatch shortcuts.
- Project and Dispatch client pickers distinguish duplicate names by site or contact. Dispatch assignment buttons stay disabled until a valid same-day window has availability data.

The company creation dialog shows a new administrator’s temporary password once, with a copy action and explicit dismissal. Company ownership lists eligible members and explains exclusions. Account settings show verification status for unverified accounts.

Account settings use the shared profile fields, confirmation prompts, and icon actions for session sign-out and passkey removal. System appearance follows the device preference. Pending requests can be withdrawn by the applicant or rejected by an administrator without creating an inactive membership.

Account settings use the brand tabs for Profile, Security, Preferences and Companies. Keep unsaved fields when switching tabs. Display name and birthday share a single save. Team shows the pending count before the access tab opens, with a searchable table at desktop widths and compact cards on phones. Platform company details show initial password setup and email verification independently.

The admin dashboard uses linked availability and approval counts alongside today's jobs. Daily deployment keeps single-job copy and print actions on each job, separate from the full-day actions. Resource pickers show booking conflicts inline. Repeatable tasks default to editing one occurrence and require an explicit choice to include following unfinished tasks.
