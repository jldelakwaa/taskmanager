# Daily reports and task history

Implemented 2026-10-29. This feature uses existing task activity records; no new schema migration is needed beyond the shared workspace setup.

## Using the report

Open `/reports` and choose a date, user, and project. Date, user, project, and view are saved in the URL for reloads and shared links.

- **Activity** is the default in the authenticated workspace. It shows recorded changes on that date, attributed to the person who made each change. The user filter is labeled **Changed by**.
- **Planned tasks** shows tasks scheduled on the date, including overnight intervals that continue into it. It uses their current assignee/status; the user filter is labeled **Assigned to**. An interval ending exactly at midnight does not appear on the following day. Unscheduled tasks do not appear in the plan.
- Selecting a calendar day opens its **Planned tasks** report. Sidebar navigation to Daily report opens current-day activity.
- The public preview can demonstrate planned tasks. It does not invent work history or fetch company activity.

## What activity means

Each successful task creation/update writes an immutable before/after event in the same transaction. Status, title, description, reassignment, project, scheduling, due date, and archive changes can be inspected through **View changes**. Saves without field changes are labeled explicitly.

The log shows the title and state recorded in that event. Later renaming, reassignment, rescheduling, project moves, reopening, and archiving do not replace past snapshots. Project filtering uses the project immediately after the event, not the task's current project. Names for actors, assignees, and projects resolve from today's directory using stable IDs, so profile/project renames can change displayed names without changing historical attribution.

Status summary cards count **unique tasks** within the selected filters:

- **Completed**: entered Done, including creation as Done.
- **Started**: entered In progress, including creation in that state.
- **On hold**: entered On Hold, including creation in that state.
- **Reopened**: left Done for another status.
- **Tasks touched**: distinct tasks with visible events.
- **Recorded changes**: all matching events, including multiple completions/reopens and saves without field changes.

A task can appear in several summary cards. Completing the same task twice on one day counts once in Completed, while both events remain in the log. Work completed late belongs to the date of its recorded transition, regardless of scheduled/due date.

Daily boundaries are local midnight to the next local midnight in the workspace timezone, with an inclusive start and exclusive end. They handle daylight-saving days without assuming 24 hours. Logs display that timezone and event timestamps to the second. New events use the database clock when the activity row is written.

These are records of app changes, not time tracking or reconstructed accomplishments before logging began. Narrative work updates, hours worked, CSV export, and printable reports remain future features.

## History and permissions

Open an existing task and expand **Task history**, or select **View task history** on a report event. History is read-only and paginated. Refreshing/expanding history does not submit the task editor.

- Admins and Managers can read reports and task history throughout their configured workspace.
- Members' daily reports contain only events they authored. They retain their own past contributions after reassignment, so the new assignee does not inherit their completed-work credit.
- A Member currently assigned a task can read its full history for handover/context. After reassignment, they can read only their own events for that task, not later changes by others.
- Inactive membership blocks all report/history access. Other workspaces' IDs never grant access. Directory emails and raw event snapshots are not exposed by these report DTOs.
- Archived tasks remain in historical reports; active task lists can omit them without erasing work history.

## Read-only endpoints

All endpoints require an authenticated session and active database membership. Results are private and not cached.

| Endpoint | Filters |
| --- | --- |
| `GET /api/workspace/report` | Required `date=YYYY-MM-DD`; optional `userId`, `projectId`, `limit`, `cursor` |
| `GET /api/workspace/history` | Required `taskId`; optional `limit`, `cursor` |

`limit` is 1–100 (default 50). Results are newest first, ordered by event ID, with a descending cursor. Return shape: `{ items, nextCursor, summary, timezone }`. Report summaries cover all matching events, not only the loaded page; history summaries are null. The UI provides Load more activity, Refresh activity, loading/empty states, and retry on failure.

Record fields: `id`, `taskId`, `title`, `actorId`, `actorName`, `projectId`, `projectName`, `status`, `at`, `action`, `changes`. Each change contains the field/label/kind and human-readable before/after values. Mutation requests cannot supply an event timestamp or edit history.

## Verification

- `pnpm test:workspace`: snapshot stability after reassignment/renaming/rescheduling/archival; actor/project scope; unique completion/reopen counts; local midnight and DST boundaries; pagination beyond 100 events; cross-workspace and Member restrictions; overnight planned intervals.
- `pnpm build` then `pnpm test:workspace-ui`: real browser-to-database reporting with two users, former-assignee access, filters preserved on reload, Load more activity, planned/history dialogs, read-only history refresh, desktop/mobile dark-mode containment, and public preview isolation.

Tests use ephemeral PostgreSQL and test-only accounts. Production migrations, initial account/membership setup, and deployment are separate release steps described in [WORKSPACE-BACKEND.md](WORKSPACE-BACKEND.md).
