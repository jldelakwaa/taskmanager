import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "./brand-logo";

export function StatusScreen({ title, description, headingId = "status-title", icon, busy = false, className, children }: {
  title: string;
  description: string;
  headingId?: string;
  icon?: ReactNode;
  busy?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return <main className={cn("grid min-h-dvh w-full place-items-center bg-background px-4 py-8 text-sm text-foreground", className)}>
    <div className="w-full max-w-lg space-y-6">
      <Link href="/" className="mx-auto block w-48" aria-label="Coliconstruct home"><BrandLogo priority /></Link>
      <section aria-labelledby={headingId} aria-busy={busy} className="space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8">
        {icon && <span className="grid size-12 place-items-center rounded-lg bg-secondary text-primary" aria-hidden="true">{icon}</span>}
        <h1 id={headingId} className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="leading-relaxed text-muted-foreground">{description}</p>
        {children}
      </section>
      <p className="text-center text-xs text-muted-foreground">Coliconstruct Engineering Services</p>
    </div>
  </main>;
}
