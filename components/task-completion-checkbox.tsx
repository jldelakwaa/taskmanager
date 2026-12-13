"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { Checkbox } from "./ui/checkbox";

export function TaskCompletionCheckbox({ task, onUpdate }: { task: Task; onUpdate?: (task: Task) => Promise<boolean> }) {
  const { saving } = useWorkspaceData();
  const [pending, setPending] = useState(false);
  const label = `${task.status === "Done" ? "Reopen" : "Complete"} task ${task.title}`;
  return <label className="relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center" title={label} onClick={event => event.stopPropagation()}>
    <Checkbox aria-label={label} aria-busy={pending} checked={task.status === "Done"} disabled={saving || pending || !onUpdate} className={pending ? "opacity-0 disabled:opacity-0" : undefined} onChange={async event => {
      if (!onUpdate || pending || saving) return;
      const status = event.target.checked ? "Done" : "To do";
      setPending(true);
      try { await onUpdate({ ...task, status }); } finally { setPending(false); }
    }} />
    {pending && <LoaderCircle aria-hidden="true" className="pointer-events-none absolute size-4 text-primary motion-safe:animate-spin" />}
  </label>;
}
