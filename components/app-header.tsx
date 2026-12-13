"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { PageHeaderTitle } from "./page-heading";

export function AppHeader({ title, name, navigation, badge, actions, children, className }: { title: string; name?: string; navigation?: ReactNode; badge?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  const [compact, setCompact] = useState(true);
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = header.current, container = node?.parentElement;
    if (!node || !container) return;
    const update = () => container.style.setProperty("--app-header-height", `${node.getBoundingClientRect().height}px`);
    update(); const observer = new ResizeObserver(update); observer.observe(node);
    return () => { observer.disconnect(); container.style.removeProperty("--app-header-height"); };
  }, []);
  return <header ref={header} className={cn("sticky top-0 z-30 flex shrink-0 items-center gap-1 border-b border-border bg-shell-header text-shell-header-foreground px-2 sm:gap-3 sm:px-4", compact ? "h-12 py-1" : "h-18 py-3", className)}>
    {navigation}
    <Button variant="ghost" size="icon-sm" aria-label={compact ? "Expand page header" : "Shrink page header"} title={compact ? "Expand page header" : "Shrink page header"} aria-expanded={!compact} onClick={() => setCompact(value => !value)}><ChevronsUpDown aria-hidden="true" /></Button>
    <PageHeaderTitle title={title} />{badge}{children}
    <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
      {name && <span className="max-w-24 truncate text-xs text-inherit opacity-85 sm:max-w-48" title={name} data-header-user>{name}</span>}
      {actions}
    </div>
  </header>;
}
