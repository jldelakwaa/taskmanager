"use client";

import { LoaderCircle } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { Checkbox } from "./ui/checkbox";

export function TaskCompletionCheckbox({ task, onUpdate }: { task: Task; onUpdate?: (task: Task) => Promise<boolean> }) {
  const { saving,progressPending } = useWorkspaceData();
  const {progress}=useTaskActions();
  const pending=progressPending(task.id);
  const label = `${task.status === "Done" ? "Reopen" : "Complete"} task ${task.title}`;
  return <label className="relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center" title={label} onClick={event => event.stopPropagation()}>
    <Checkbox aria-label={label} aria-busy={pending} checked={task.status === "Done"} disabled={saving || !onUpdate} onChange={event=>{if(onUpdate&&!saving)void progress(task,{status:event.target.checked ? "Done" : "To do"});}} />
    {pending && <LoaderCircle aria-hidden="true" className="pointer-events-none absolute right-0 top-0 size-2.5 text-primary motion-safe:animate-spin" />}
  </label>;
}
