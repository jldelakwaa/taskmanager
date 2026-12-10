# Coliconstruct UI theme

This is the required UI direction for this repository, including future sessions.
Use shadcn/ui with Tailwind CSS v4 for every new interface and progressively
migrate existing interfaces when editing them.

## Source of truth

- `app/ui-theme.css`: semantic light/dark colors and radii.
- `components.json`: shadcn registry configuration (New York, Lucide, TypeScript).
- `components/ui/`: shared shadcn components owned by this project.
- `lib/utils.ts`: shared `cn` class merger.
- `components/form-dialog.tsx`: reusable form modal with save protection and focus restoration.
- `components/form-field.tsx`: shared labels and help text associated with real form controls.
- `components/projects-panel.tsx` and `ProjectDialog` in
  `components/admin-workspace.tsx`: the first migrated page and form.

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
  `app/layout.tsx` applies the preference before paint. Tailwind's `dark` variant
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

- Shared tokens, registry configuration, Button, Input, Textarea, Label, Table,
  Badge, Progress, and Dialog.
- Projects directory and create/edit project form.
- Mobile Projects table scroll guidance and fixed action column.
- Task and member editors, including schedules, member-only progress controls,
  draft/conflict handling, and task archive confirmation.
- Company creation, join request, company code editing, and company access
  confirmation modals. `AppDialog` now delegates to `FormDialog`.
- Task history dialog, inline history, and shared activity feed presentation.
- Removed obsolete native-dialog and activity-feed CSS after their migration.

Remaining areas, in order:

1. Team tabs, member table, invitations, and account access.
2. Tasks board/table, filters, calendar controls, and archived-task lists.
3. Report controls, company/account settings, platform administration, and authentication.
4. Public marketing controls, with their existing marketing composition preserved.

Legacy CSS remains for unmigrated screens. Do not mix legacy action/control
classes such as `primary-button`, `secondary-button`, `task-dialog`, `admin-table`,
or `project-card` into migrated components. Remove obsolete rules when their
last consumer is migrated. Update this checklist as areas are completed.

Local component customizations to preserve when updating registry components:

- Input is 40px high; Button icon actions are 36px square.
- NativeSelect fills its container, is 40px high, and uses 16px mobile text.
- Table accepts `containerProps` for a focusable, labelled scroll region.
- Progress forwards `value` to its primitive for accessible progress values.
- Destructive Button/Badge use the semantic foreground in both themes.

## Verification

Run `pnpm lint`, `pnpm build`, and the relevant isolated browser suites
(`pnpm test:workspace-ui`, `pnpm test:companies-ui`) when migrating shared UI.
Inspect desktop/mobile screenshots in both themes, including long text, empty
states, modal focus, validation, failed saves, and disabled/pending controls.
Use the suites' temporary databases; do not write production data for a UI check.
