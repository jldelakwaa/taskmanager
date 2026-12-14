# Projects: Construction Projects feature plan

Reviewed December 14, 2026 against the local commercial construction plugin source.
The legacy hosted Kintone deployment was not audited in this change. No Kintone
records or plugin files were changed; no migration or schema expansion is included.

## Implemented in Taskmanager

- Expandable project task lists and shared create/details/checklist controls.
- Full project history without a monthly project filter.
- Table / Gantt views, local search, status filters and sorting.
- Gantt dates use the existing task schedule, colors and task details. Fit/Days/Weeks/
  Months zoom and Today navigate the chart. Undated tasks remain listed.
- Calendar project filter uses a searchable picker and stable project IDs in the URL.

## Proposed order — not implemented

| Stage | Addition | Legacy evidence and intended behavior |
| --- | --- | --- |
| 1 | Project details | Add optional manager, Planning/In progress/On hold/Completed status, project start/target finish, client and site address. Legacy projects map PROJECT_MANAGER, STATUS, START_DATE, EXPECTED_END_DATE, CLIENT_NAME and ADDRESS. Keep the directory compact and put optional fields in project details. |
| 2 | WBS and phases | Legacy task table uses hierarchical WBS and numeric ordering. Add optional phase grouping and WBS (1, 1.1, 1.2) only for construction projects; ordinary task lists stay simple. |
| 3 | Progress and overdue | Legacy task/subtask rows carry progress percentages and overdue-only aging. Begin with derived task/checklist completion and overdue days. Physical progress, if requested, must be a separate explicit field; completed-task ratio is not construction progress. |
| 4 | Project PDF | Legacy projects-customization.pdf.js exports the project header, task/subtask schedule, progress and assignments. Start with a clean fixed PDF template; defer the legacy header image cropping/signature/template builder. |
| 5 | Advanced schedule | Legacy Gantt has optional predecessor links. Add dependencies and milestones only after defining blocked-work behavior. Drag/resize should use the existing confirmation and versioned save path; no automatic cascading date changes until agreed. Milestones are a new proposal. |

## Keep optional / later

- Legacy dated subtasks are separate scheduled records with assignees and percentages.
  Taskmanager subtasks remain the requested simple checklist. Decide explicitly before
  adding a separate scheduled child-task model; do not silently convert checklists.
- Manpower has its own app and roster. Add project team membership first if needed;
  crew allocation is a later workflow with separate access rules.
- Finance ledger, budget/billing, app chat, reactions and attachments are separate
  modules in the legacy source. Keep them out of core task forms until needed.
- Baseline-versus-actual tracking and weighted progress would be new functionality;
  define their reporting meaning before implementing.

## Implementation safeguards for the next stage

Add optional fields with backward-compatible defaults; preserve existing project IDs,
task links, immutable activity, tenant scope and current Admin-only project access.
Keep manual project status separate from computed task completion. Decide project
member visibility before expanding permissions. No automatic migration from Kintone.

## Source files reviewed

- commercial construction/AGENTS.md and plan.txt: project/task/subtask field mapping.
- customization/projects-customization.render.js: inline WBS/task/subtask rows,
  overdue aging, manpower and finance views.
- gantt-plugin/desktop/desktop.js: WBS sorting, dated task bars, progress and optional
  predecessor links; legacy chart skips tasks lacking dates.

Recommended next implementation: Stage 1 project details, then Stage 2 WBS/phases.
