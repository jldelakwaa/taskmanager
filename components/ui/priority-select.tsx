"use client";

import { useState } from "react";
import { Circle } from "lucide-react";
import type { Priority } from "@/lib/preview-tasks";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { cn } from "@/lib/utils";

export const priorityColors = { High: "text-destructive", Medium: "text-primary", Low: "text-status-success" };
export const priorityPillColors = { High: "border-destructive/25 bg-destructive/10 text-destructive", Medium: "border-primary/25 bg-primary/10 text-task-blue-fg", Low: "border-status-success/25 bg-status-success/10 text-status-success" };
export function PriorityLabel({ priority }: { priority: Priority }) {
  return <span className="inline-flex items-center gap-2"><Circle aria-hidden="true" className={cn("size-3 shrink-0 fill-current", priorityColors[priority])} />{priority}</span>;
}
export function PrioritySelect({ id, name, defaultValue = "Low", value, onValueChange, disabled, className, appearance = "field", "aria-label": label, "aria-describedby": describedBy }: {
  id?: string; name?: string; defaultValue?: Priority; value?: Priority; onValueChange?: (value: Priority) => void;
  disabled?: boolean; className?: string; appearance?: "field" | "pill" | "inline"; "aria-label"?: string; "aria-describedby"?: string;
}) {
  const [selected, setSelected] = useState(defaultValue);
  return <Select name={name} value={value ?? selected} disabled={disabled} onValueChange={next => { setSelected(next as Priority); onValueChange?.(next as Priority); }}>
    <SelectTrigger id={id} aria-label={label} aria-describedby={describedBy} title={label} appearance={appearance} className={cn(appearance === "pill" && priorityPillColors[value ?? selected], className)}><SelectValue /></SelectTrigger>
    <SelectContent>{(["High", "Medium", "Low"] as const).map(priority => <SelectItem key={priority} value={priority}><PriorityLabel priority={priority} /></SelectItem>)}</SelectContent>
  </Select>;
}
