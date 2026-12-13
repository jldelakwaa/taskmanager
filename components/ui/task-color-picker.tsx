"use client";
import type { Task } from "@/lib/preview-tasks";
import { TASK_COLORS } from "@/lib/task-colors";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
export function TaskColorPicker({ value, onChange, disabled, id }: { value: NonNullable<Task["color"]>; onChange: (value: NonNullable<Task["color"]>) => void; disabled?: boolean; id?: string }) {
  return <Select value={value} disabled={disabled} onValueChange={next => onChange(next as NonNullable<Task["color"]>)}><SelectTrigger id={id} aria-label="Task color"><SelectValue /></SelectTrigger><SelectContent>{TASK_COLORS.map(color => <SelectItem key={color.value} value={color.value}><span className="inline-flex items-center gap-2"><span aria-hidden="true" className={`size-3 rounded-full ${color.dot}`} />{color.label}</span></SelectItem>)}</SelectContent></Select>;
}
