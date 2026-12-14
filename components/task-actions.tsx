"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ProgressChange } from "@/lib/task-progress-queue";
import type { Task } from "@/lib/preview-tasks";

export type NewTaskDefaults = { date?: string; endDate?: string; time?: string; endTime?: string; assignee?: string; project?: string };
type Actions = { progress:(task:Task,change:ProgressChange)=>Promise<void>; create: (defaults?: NewTaskDefaults) => void; open: (task: Task) => void; update: (task: Task, baseTask?:Task) => Promise<boolean> };
const TaskActions = createContext<Actions | null>(null);

export function TaskActionsProvider({ children, ...actions }: Actions & { children: ReactNode }) {
  return <TaskActions value={actions}>{children}</TaskActions>;
}

export function useTaskActions() {
  const actions=useContext(TaskActions);
  if(!actions) throw new Error("Task actions require a workspace.");
  return actions;
}
