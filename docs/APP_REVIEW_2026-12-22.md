# Task Manager review · 22 December 2026

## What to fix first

| Priority | Finding | Recommended change | How to verify |
| --- | --- | --- | --- |
| 1 | The local configuration cannot send password resets or signup verification. The sender is empty and the Gmail app password fails the application's format check. | Set AUTH_EMAIL_FROM and a valid GMAIL_APP_PASSWORD through the environment's secret settings. Run pnpm auth:check-gmail before an authorized inbox test. Check deployment settings separately. | A test account receives both messages. Recovery works once, and an expired or reused link fails. |
| 2 | Projects store the client name and address. Editing a project looks up the first matching name. Dispatch skips automatic contact selection when names are ambiguous. A rename or two clients with the same name can break the handoff. | Store the selected client ID on projects. Preserve saved names and addresses on historical tasks. Link old projects automatically only when the match is unique, and offer a picker for ambiguous records. | Create two clients with the same name, select the second, rename it and reopen the project. A new dispatch should still select that client. |
| 3 | A multi-day task can open the Dispatch pickers even though availability is unknown and the server rejects an overnight dispatch. | Show a short inline message when Dispatch has no valid same-day window. Keep ordinary multi-day tasks available. Offer to split the booking into daily dispatches. | A conflicting worker never appears available during an unchecked window. A normal multi-day task can still be saved. |

## Improvements worth adding

- **Clients and projects.** Fetch just clients and their contact details when opening the client list or project editor. Both currently load workers, vehicles, bookings and the day's jobs as well. Keep availability checks current when assigning resources.
- **Daily deployment.** Add a print or copy action per task alongside the existing day-wide sheet. Include the site, contact, times, crew, drivers and vehicles for that job. This would let a supervisor share one assignment with a crew that works offline.
- **Repeatable tasks.** Store a series identifier for new repeats. Start with separate choices for editing one occurrence or this and future occurrences. Preview booking conflicts before applying changes and leave completed work untouched.
- **Client cleanup.** Warn on a matching normalized phone number or email when creating a client. Let the user open the matching record or continue when multiple clients share a contact.

## Changes made in this review

- Removed Add site from the shared client form. New clients have a single multiline address. Clients saved without an address can now add one later. Existing multi-site records keep their saved entries.
- Added a phone mask for local and +63 Philippine mobile numbers and search across both formats. Landlines and extensions remain editable.
- Restored the specific missing-time messages in task forms. Changing the related time or toggling Dispatch clears the previous error.

## Evidence and scope

The browser checks use temporary databases and local app builds. They cover public and signed-in screens, admin and member roles, company switching, projects, tasks, calendar, reports, dispatch, client records, notifications and settings. Small-screen tests use browser viewports. Hosted settings, actual mailbox delivery, live Google consent and physical-device behavior remain unverified.

Implementation references include [email configuration](../lib/auth-email.mjs), [project editing](../components/admin-workspace.tsx), [dispatch prefill](../lib/dispatch.ts), [dispatch controls](../components/dispatch-fields.tsx), [schedule requests](../components/use-schedule.ts) and [booking validation](../lib/dispatch-store.mjs).
