"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { PageHeaderTitle } from "./page-heading";

export function AppHeader({
  title,
  name,
  navigation,
  badge,
  actions,
  children,
  className,
}: {
  title: string;
  name?: string;
  navigation?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const compact = name && !badge;
  const user = name && (
    <span
      className={cn(
        "truncate text-xs text-inherit opacity-85 sm:max-w-48",
        compact
          ? "max-[480px]:text-[11px] max-[480px]:leading-4 min-[481px]:max-w-24 min-[481px]:order-1 min-[481px]:ml-auto"
          : "max-w-24",
      )}
      title={name}
      data-header-user
    >
      {name}
    </span>
  );
  return (
    <header
      className={cn(
        "sticky top-0 z-30 flex h-12 shrink-0 items-center gap-1 border-b border-border bg-shell-header px-2 py-1 text-shell-header-foreground sm:gap-3 sm:px-4",
        className,
      )}
    >
      {navigation}
      {compact ? (
        <div className="contents max-[480px]:flex max-[480px]:min-w-0 max-[480px]:flex-1 max-[480px]:flex-col max-[480px]:[&>h1]:text-sm max-[480px]:[&>h1]:leading-5">
          <PageHeaderTitle title={title} />
          {user}
        </div>
      ) : (
        <PageHeaderTitle title={title} />
      )}
      {badge}
      {children}
      <div className={cn("flex shrink-0 items-center gap-1 sm:gap-3", compact ? "min-[481px]:order-2" : "ml-auto")}>
        {!compact && user}
        {actions}
      </div>
    </header>
  );
}
