import { BrandLogo } from "./brand-logo";
import { LoaderCircle } from "lucide-react";
import { Skeleton } from "./ui/skeleton";

export function LoadingIndicator({ label = "Loading…" }: { label?: string }) {
  return <span className="loading-indicator inline-flex items-center gap-2 text-sm" role="status">
    <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
    <span>{label}</span>
  </span>;
}

export function ContentLoading({ label = "Loading…" }: { label?: string }) {
  return <div className="content-loading w-full min-w-0 py-6 text-muted-foreground" aria-busy="true">
    <LoadingIndicator label={label} />
    <div className="mt-5 divide-y divide-border" aria-hidden="true">
      {[0, 1, 2].map(row => <div className="flex justify-between gap-6 py-5" key={row}><Skeleton className={row === 1 ? "h-3 w-1/3" : "h-3 w-5/12"} /><Skeleton className="h-3 w-1/5" /></div>)}
    </div>
  </div>;
}

export function PageLoading() {
  return <div className="page-loading grid min-h-dvh w-full place-items-center bg-background px-4 py-8 text-sm text-muted-foreground" aria-busy="true">
    <div className="flex w-full max-w-60 flex-col items-center gap-4">
      <BrandLogo priority />
      <span className="font-medium">Task Manager</span>
      <Skeleton className="mt-4 h-1 w-32" aria-hidden="true" />
      <LoadingIndicator />
    </div>
  </div>;
}
