"use client";
import { CheckCheck, Circle, Clock3, Pause } from "lucide-react";
import { STATUSES, type Status, type Subtask } from "@/lib/preview-tasks";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
export const statusPillColors = { "To do": "border-border bg-muted text-task-gray-fg", "In progress": "border-primary/25 bg-primary/10 text-task-blue-fg", Done: "border-status-success/25 bg-status-success/10 text-status-success", "On Hold": "border-status-warning/25 bg-status-warning/10 text-status-warning" };
const icons = { "To do": Circle, "In progress": Clock3, Done: CheckCheck, "On Hold": Pause };
export function StatusLabel({ status }: { status: Status }) {
  const Icon = icons[status];return <span className="inline-flex items-center gap-1.5"><Icon aria-hidden="true" className="size-3.5" />{status}</span>;
}
export function TaskStatusSelect({ value, onValueChange, disabled, label, appearance = "pill", subtasks }: { value: Status; onValueChange: (value: Status) => void; disabled?: boolean; label: string; appearance?: "pill" | "inline"; subtasks?: Subtask[] }) {
  return <Select value={value} disabled={disabled || !!subtasks?.length && subtasks.every(item=>item.done)} onValueChange={value => onValueChange(value as Status)}><SelectTrigger appearance={appearance} aria-label={label} title={label} className={appearance === "pill" ? statusPillColors[value] : "text-foreground"}><SelectValue /></SelectTrigger><SelectContent>{STATUSES.map(status => <SelectItem key={status} value={status} disabled={status === "Done" && !!subtasks?.some(item=>!item.done)}><StatusLabel status={status} /></SelectItem>)}</SelectContent></Select>;
}
