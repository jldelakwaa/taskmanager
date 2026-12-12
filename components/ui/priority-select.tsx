"use client";

import { useState, type ComponentProps } from "react";
import { Circle } from "lucide-react";
import { NativeSelect } from "./native-select";
import { cn } from "@/lib/utils";

const colors = { High: "text-destructive", Medium: "text-status-warning", Low: "text-status-success" };

export function PrioritySelect({ defaultValue = "Medium", ...props }: Omit<ComponentProps<typeof NativeSelect>, "defaultValue" | "value" | "onChange"> & { defaultValue?: keyof typeof colors }) {
  const [value, setValue] = useState(defaultValue);
  return <div className="relative min-w-0">
    <NativeSelect {...props} className="pl-9" value={value} onChange={event => setValue(event.target.value as keyof typeof colors)}>
      {Object.keys(colors).map(priority => <option key={priority}>{priority}</option>)}
    </NativeSelect>
    <Circle aria-hidden="true" className={cn("pointer-events-none absolute top-1/2 left-3 size-3 -translate-y-1/2 fill-current", colors[value], props.disabled && "opacity-50")} />
  </div>;
}
