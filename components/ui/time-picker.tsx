import type { ComponentProps } from "react";
import { Clock3 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "./input";

/** shadcn's time-input pattern, using the workspace's minute precision. */
export function TimePicker({ className, ...props }: Omit<ComponentProps<typeof Input>, "type" | "step">) {
  return <div className="relative min-w-0">
    <Clock3 aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
    <Input {...props} type="time" step={60} data-slot="time-picker" className={cn("appearance-none bg-background pl-9 [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none", className)} />
  </div>;
}
