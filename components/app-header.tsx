"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PageHeaderTitle } from "./page-heading";

export function AppHeader({ title, name, navigation, badge, actions, children, className }: { title: string; name?: string; navigation?: ReactNode; badge?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return <header className={cn("sticky top-0 z-30 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-shell-header px-2 py-1 text-shell-header-foreground sm:gap-3 sm:px-4", className)}>
    {navigation}
    <PageHeaderTitle title={title} />{badge}{children}
    <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
      {name && <span className="max-w-24 truncate text-xs text-inherit opacity-85 sm:max-w-48" title={name} data-header-user>{name}</span>}
      {actions}
    </div>
  </header>;
}
