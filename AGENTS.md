<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Interface conventions

- All new or edited UI must follow [docs/UI_THEME.md](docs/UI_THEME.md).
  Use the shared shadcn/ui components in `components/ui`, Tailwind utilities,
  and semantic tokens in `app/ui-theme.css`. Projects and its create/edit
  dialog are the reference implementation. This applies to future sessions.
- Extend shared component variants when needed. Do not add another button,
  modal, field, table, or light/dark theme implementation with page-specific CSS.
- Migrate existing screens incrementally; preserve pending, disabled, validation,
  keyboard, permissions, and data behavior. Track completed areas in the theme guide.

- Record actions in tables and cards (edit, activate/deactivate, archive/restore,
  copy and revoke) use icon-only buttons without visible action labels.
- Give every icon-only action a descriptive `aria-label` and matching `title`
  tooltip, preserve keyboard focus and disabled/pending states, and use a
  consistent hit area. Destructive actions still require confirmation.
- Keep navigation, field labels, primary form submissions and confirmation
  choices readable; they are not record-action labels.
- Maintain one Platform Admin account and one Company Admin per company.
  Changing the Company Admin is an atomic handover, not adding a second admin.
