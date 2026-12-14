"use client";

import { cn } from "@/lib/utils";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { Checkbox } from "./ui/checkbox";

export function TaskCompletionCheckbox({ task, onUpdate }: { task: Task; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean> }) {
  const { saving,progressPending } = useWorkspaceData();
  const {progress}=useTaskActions();
  const pending=progressPending(task.id);
  if(task.subtasks?.length){
    const total=task.subtasks.length,done=task.subtasks.filter(item=>item.done).length;
    const text=`${done} of ${total} subtasks complete for ${task.title}`;
    return <span role="status" data-slot="task-checklist-progress" aria-label={text} aria-busy={pending} title={text} className={cn("inline-flex size-9 shrink-0 items-center justify-center text-xs font-medium tabular-nums",done===total ? "text-status-success" : "text-muted-foreground")} onClick={event=>event.stopPropagation()}>{done}/{total}</span>;
  }
  const label = `${task.status === "Done" ? "Reopen" : "Complete"} task ${task.title}`;
  return <label className="relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center" title={label} onClick={event => event.stopPropagation()}>
    <Checkbox pending={pending} aria-label={label} aria-busy={pending} checked={task.status === "Done"} disabled={saving || !onUpdate} onChange={event=>{if(onUpdate&&!saving)void progress(task,{status:event.target.checked ? "Done" : "To do"});}} />
  </label>;
}
