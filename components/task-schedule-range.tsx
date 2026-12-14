"use client";

import type { Task } from "@/lib/preview-tasks";
import { taskDeadline, taskScheduleEnd, taskDurationDays, taskOverdueDays } from "@/lib/workspace-client";
import { cn } from "@/lib/utils";
import { TaskSchedulePopover } from "./task-schedule-popover";
import { Badge } from "./ui/badge";

function dateLabel(date: string, time?: string, compact = false) {
  const value = new Date(`${date}T${time || "12:00"}:00`);
  if (!Number.isFinite(value.getTime())) return date;
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", ...(!compact ? {year: "numeric" as const} : {}), ...(time ? { hour: "numeric", minute: "2-digit" } : {}) }).format(value);
}

/** One compact schedule range for both Table and Daily. */
export function TaskScheduleRange({ task, today, onUpdate, wrap = false, metrics = false }: { task: Task; today: string; wrap?: boolean; metrics?: boolean; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean> }) {
  const end = taskScheduleEnd(task);
  const duration=taskDurationDays(task);
  const deadline = taskDeadline({ ...task, dueDate: end }, today);
  return <div className={cn("flex items-center gap-1.5",wrap ? "flex-wrap" : "whitespace-nowrap")} aria-label="Task schedule">
    <TaskSchedulePopover task={task} field="schedule" onUpdate={onUpdate}>
      <Badge variant="outline" className="rounded-full bg-muted/50 font-normal" title={task.date ? `Start: ${dateLabel(task.date, task.time)}` : "No start date"}>{wrap && "Start · "}{task.date ? dateLabel(task.date, task.time, wrap && task.date.slice(0,4) === today.slice(0,4)) : "No start"}</Badge>
    </TaskSchedulePopover>
    {!wrap && <span aria-hidden="true" className="text-muted-foreground">–</span>}
    <TaskSchedulePopover task={task} field="deadline" onUpdate={onUpdate}>
      <Badge variant="outline" className={cn("rounded-full bg-primary/10 font-normal text-task-blue-fg", deadline === "overdue" && "border-destructive/25 bg-destructive/10 text-destructive")} title={end ? `End: ${dateLabel(end, task.endTime)}${deadline === "overdue" ? " · Overdue" : deadline === "today" ? " · Due today" : ""}` : "No end date"}>{wrap && "End · "}{end ? dateLabel(end, task.endTime, wrap && end.slice(0,4) === today.slice(0,4)) : "No end"}</Badge>
    </TaskSchedulePopover>
    {metrics && <Badge variant="outline" aria-label={`Duration: ${duration===null ? "Not set" : `${duration} ${duration===1 ? "day" : "days"}`}`} className="rounded-full bg-secondary/50 font-normal text-muted-foreground" title="Duration in calendar days, including the start and end dates. Midnight time endings are exclusive.">{duration===null ? "—" : `${duration}d`}</Badge>}
  </div>;
}

/** Shared aging indicator, separate from the schedule range. */
export function TaskAgingBadge({task,today}:{task:Task;today:string}) {
  const end=taskScheduleEnd(task),days=taskOverdueDays(task,today);
  return <Badge variant="outline" aria-label={`Aging: ${end ? `${days} ${days===1 ? "day" : "days"}` : "Not set"}`} className={cn("rounded-full font-normal",days>0 ? "border-destructive/25 bg-destructive/10 text-destructive" : "bg-muted/50 text-muted-foreground")} title="Days past the end date. Completed tasks have no active aging.">{end ? `${days}d` : "—"}</Badge>;
}
