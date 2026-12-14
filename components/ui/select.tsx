"use client";

import { Select as SelectPrimitive } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;
export function SelectTrigger({ className, children, appearance = "field", ...props }: ComponentProps<typeof SelectPrimitive.Trigger> & { appearance?: "field" | "pill" | "inline" }) {
  return <SelectPrimitive.Trigger {...props} data-slot="select-trigger" data-appearance={appearance} className={cn("flex min-w-0 cursor-pointer items-center gap-2 border outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50", appearance === "inline" ? "h-9 w-fit justify-start rounded-md border-transparent bg-transparent px-0 text-xs font-medium" : appearance === "pill" ? "h-9 w-fit justify-center rounded-full px-3 text-xs font-medium" : "h-10 w-full justify-between rounded-md border-input bg-transparent px-3 text-base shadow-xs dark:bg-input/30 md:text-sm", className)}>
    {children}{appearance === "field" && <SelectPrimitive.Icon><ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" /></SelectPrimitive.Icon>}
  </SelectPrimitive.Trigger>;
}
export function SelectContent({ children, className, ...props }: ComponentProps<typeof SelectPrimitive.Content>) {
  return <SelectPrimitive.Portal><SelectPrimitive.Content {...props} position="popper" sideOffset={4} className={cn("z-50 max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md", className)}>
    <SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
  </SelectPrimitive.Content></SelectPrimitive.Portal>;
}
export function SelectItem({ children, className, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return <SelectPrimitive.Item {...props} className={cn("relative flex min-h-9 cursor-default items-center rounded-sm py-2 pr-8 pl-3 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground", className)}>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    <SelectPrimitive.ItemIndicator className="absolute right-2"><Check aria-hidden="true" className="size-4" /></SelectPrimitive.ItemIndicator>
  </SelectPrimitive.Item>;
}
