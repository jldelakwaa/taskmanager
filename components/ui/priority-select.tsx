"use client";

import { useState } from "react";
import { Circle } from "lucide-react";
import type { Priority } from "@/lib/preview-tasks";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";
import { cn } from "@/lib/utils";

export const priorityColors = { High: "text-destructive", Medium: "text-primary", Low: "text-status-success" };
export function PriorityLabel({ priority }: { priority: Priority }) {
  return <span className="inline-flex items-center gap-2"><Circle aria-hidden="true" className={cn("size-3 shrink-0 fill-current", priorityColors[priority])} />{priority}</span>;
}
export function PrioritySelect({ id, name, defaultValue = "Medium", value, onValueChange, disabled, className, "aria-label": label, "aria-describedby": describedBy }: {
  id?: string; name?: string; defaultValue?: Priority; value?: Priority; onValueChange?: (value: Priority) => void;
  disabled?: boolean; className?: string; "aria-label"?: string; "aria-describedby"?: string;
}) {
  const [selected, setSelected] = useState(defaultValue);
  return <Select name={name} value={value ?? selected} disabled={disabled} onValueChange={next => { setSelected(next as Priority); onValueChange?.(next as Priority); }}>
    <SelectTrigger id={id} aria-label={label} aria-describedby={describedBy} className={className}><SelectValue /></SelectTrigger>
    <SelectContent>{(["High", "Medium", "Low"] as const).map(priority => <SelectItem key={priority} value={priority}><PriorityLabel priority={priority} /></SelectItem>)}</SelectContent>
  </Select>;
}
