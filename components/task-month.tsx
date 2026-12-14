"use client";
import type { ReactNode } from "react";
import type { Task } from "@/lib/preview-tasks";
import { TasksTable } from "./task-views";
import { TaskTableCard } from "./task-table-card";

export function TaskMonth({ tasks, today, assignmentActions, onEdit, onUpdate }: {
  tasks: Task[]; today: string; assignmentActions?: ReactNode;
  onEdit: (task: Task) => void; onUpdate: (task: Task, baseTask?:Task) => Promise<boolean>;
}) {
  return <div className="space-y-3 p-2 sm:p-3">
    {assignmentActions}
    <TaskTableCard label="Monthly task list">
    <TasksTable tasks={tasks} today={today} onEdit={onEdit} onUpdate={onUpdate} />
  </TaskTableCard></div>;
}
