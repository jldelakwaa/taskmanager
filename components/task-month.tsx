"use client";
import type { ReactNode } from "react";
import type { Task } from "@/lib/preview-tasks";
import { TasksTable, UnfinishedTasksToggle } from "./task-views";
import { TaskDateNavigation } from "./task-date-navigation";
import { TaskTableCard } from "./task-table-card";

export function TaskMonth({ tasks, today, month, onMonth, assignmentActions, includeEarlier, onIncludeEarlier, onEdit, onUpdate }: {
  tasks: Task[]; today: string; month?: string; onMonth: (value: string) => void; assignmentActions?: ReactNode;
  includeEarlier: boolean; onIncludeEarlier: (value: boolean) => void; onEdit: (task: Task) => void; onUpdate: (task: Task) => Promise<boolean>;
}) {
  return <div className="p-2 sm:p-3"><TaskTableCard label="Monthly task list" header={month ? <div className="w-full"><TaskDateNavigation leading={assignmentActions} beforeToday={<UnfinishedTasksToggle checked={includeEarlier} onChange={onIncludeEarlier} />} value={month} today={today} label="Task month" previousLabel="Previous task month" nextLabel="Next task month" onChange={onMonth} /></div> : assignmentActions}>
    <TasksTable tasks={tasks} today={today} onEdit={onEdit} onUpdate={onUpdate} />
  </TaskTableCard></div>;
}
