import type { Task } from "./preview-tasks";
export const TASK_COLORS = [
  { value: "blue", label: "Blue", classes: "bg-task-blue-bg text-task-blue-fg border-task-blue-border border-l-task-blue-solid", dot: "bg-task-blue-solid" },
  { value: "green", label: "Green", classes: "bg-task-green-bg text-task-green-fg border-task-green-border border-l-task-green-solid", dot: "bg-task-green-solid" },
  { value: "orange", label: "Orange", classes: "bg-task-orange-bg text-task-orange-fg border-task-orange-border border-l-task-orange-solid", dot: "bg-task-orange-solid" },
  { value: "red", label: "Red", classes: "bg-task-red-bg text-task-red-fg border-task-red-border border-l-task-red-solid", dot: "bg-task-red-solid" },
  { value: "purple", label: "Purple", classes: "bg-task-purple-bg text-task-purple-fg border-task-purple-border border-l-task-purple-solid", dot: "bg-task-purple-solid" },
  { value: "teal", label: "Teal", classes: "bg-task-teal-bg text-task-teal-fg border-task-teal-border border-l-task-teal-solid", dot: "bg-task-teal-solid" },
  { value: "gray", label: "Gray", classes: "bg-task-gray-bg text-task-gray-fg border-task-gray-border border-l-task-gray-solid", dot: "bg-task-gray-solid" },
] as const;
export const taskColor = (task: Pick<Task, "color">) => TASK_COLORS.find(item => item.value === task.color) || TASK_COLORS[0];
