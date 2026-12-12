"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Desktop navigation expands for a pointer or keyboard focus; mobile uses Sheet. */
export function AutoSidebar({ children, className, label }: {
  children: (compact: boolean) => ReactNode; className: string; label: string;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const compact = !hovered && !focused;
  return <aside aria-label={label} data-collapsed={compact}
    className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col overflow-x-hidden border-r border-border bg-card motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-in-out motion-reduce:transition-none lg:flex", compact ? "w-18" : "w-58", className)}
    onPointerEnter={event => { if (event.pointerType !== "touch") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}
    onFocusCapture={event => { if (event.target.matches(":focus-visible")) setFocused(true); }}
    onKeyDownCapture={event => { if (event.key === "Tab") setFocused(true); }}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    {children(compact)}
  </aside>;
}
