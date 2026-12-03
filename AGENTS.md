<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Interface conventions

- Record actions in tables and cards (edit, activate/deactivate, archive/restore,
  copy and revoke) use icon-only buttons without visible action labels.
- Give every icon-only action a descriptive `aria-label` and matching `title`
  tooltip, preserve keyboard focus and disabled/pending states, and use a
  consistent hit area. Destructive actions still require confirmation.
- Keep navigation, field labels, primary form submissions and confirmation
  choices readable; they are not record-action labels.
- Maintain one Platform Admin account and one Company Admin per company.
  Changing the Company Admin is an atomic handover, not adding a second admin.
