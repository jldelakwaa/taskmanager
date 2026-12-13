"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const sidebarItemClass = "h-11 w-11 justify-start overflow-hidden px-4 group-data-[collapsed=false]/sidebar:w-full motion-safe:transition-[width,background-color,color] motion-safe:duration-300 motion-safe:ease-in-out motion-safe:group-data-[collapsed=true]/sidebar:delay-100 motion-reduce:transition-none";

export function SidebarLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <span data-slot="sidebar-label" className={cn("shrink-0 whitespace-nowrap opacity-100 motion-safe:transition-opacity motion-safe:duration-100 motion-safe:ease-out group-data-[collapsed=true]/sidebar:opacity-0 motion-safe:group-data-[collapsed=false]/sidebar:delay-150 motion-reduce:transition-none motion-reduce:delay-0", className)}>{children}</span>;
}

/** Desktop navigation expands for a pointer or keyboard focus; mobile uses Sheet. */
export function AutoSidebar({ children, className, label }: {
  children: (compact: boolean) => ReactNode; className: string; label: string;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const compact = !hovered && !focused;
  return <aside aria-label={label} data-collapsed={compact}
    className={cn("group/sidebar sticky top-0 hidden h-dvh shrink-0 flex-col overflow-x-hidden border-r border-border bg-shell-sidebar motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-in-out motion-reduce:transition-none lg:flex", compact ? "w-18 motion-safe:delay-100" : "w-58 motion-safe:delay-0", className)}
    onPointerEnter={event => { if (event.pointerType !== "touch") setHovered(true); }}
    onPointerLeave={() => setHovered(false)}
    onFocusCapture={event => { if (event.target.matches(":focus-visible")) setFocused(true); }}
    onKeyDownCapture={event => { if (event.key === "Tab") setFocused(true); }}
    onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false); }}>
    <div data-slot="sidebar-content" className="flex min-h-0 w-58 shrink-0 flex-1 flex-col overflow-hidden">{children(compact)}</div>
  </aside>;
}
