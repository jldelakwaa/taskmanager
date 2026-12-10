"use client";

import type { ReactNode } from "react";
import { FormDialog } from "./form-dialog";

/** Compatibility entry point for company dialogs using the shared theme. */
export function AppDialog({ title, busy = false, onClose, children }: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return <FormDialog title={title} closeLabel={`Close ${title.toLowerCase()}`} busy={busy} onClose={onClose}>
    <div className="grid gap-5 text-sm leading-relaxed">{children}</div>
  </FormDialog>;
}
