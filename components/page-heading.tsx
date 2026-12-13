"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeaderTitle({ title }: { title: string }) {
  return <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight sm:text-2xl" title={title}>{title}</h1>;
}

/** Measure wrapped page controls so sticky rows below them never overlap. */
export function PageHeading({ children, sticky = false }: { children: ReactNode; sticky?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sticky || !ref.current) return;
    const heading = ref.current;
    const main = heading.closest("main");
    if (!main) return;
    const update = () => main.style.setProperty("--workspace-page-heading-height", `${heading.getBoundingClientRect().height}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(heading);
    return () => { observer.disconnect(); main.style.removeProperty("--workspace-page-heading-height"); };
  }, [sticky]);
  return <div ref={ref} className={cn("page-heading flex flex-wrap items-center justify-between gap-3", sticky && "sticky top-[var(--app-header-height,3rem)] z-20 -mx-4 border-b border-border bg-muted px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 dark:bg-background")}>{children}</div>;
}
