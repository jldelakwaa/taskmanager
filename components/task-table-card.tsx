import type { ReactNode } from "react";

/** Shared table surface for the monthly list and daily assignee groups. */
export function TaskTableCard({ label, header, children }: { label: string; header?: ReactNode; children: ReactNode }) {
  return <section aria-label={label} data-slot="task-table-card" className="min-w-0 overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
    {header && <header data-slot="task-table-card-header" className="flex flex-wrap items-center gap-2 border-b border-shell-header-foreground/15 bg-shell-header p-2 text-shell-header-foreground sm:px-3">{header}</header>}
    {children}
  </section>;
}
