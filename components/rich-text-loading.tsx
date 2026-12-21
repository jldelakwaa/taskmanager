import { Skeleton } from "./ui/skeleton";

/** Match the editor toolbar's wrapping and minimum body height while it loads. */
export function RichTextLoading({label="description"}:{label?:string}) {
  return <div className="overflow-hidden rounded-md border border-input bg-background text-foreground dark:bg-input/30">
    <div aria-hidden="true" className="flex flex-wrap gap-0.5 border-b border-border bg-muted/50 p-1">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="size-8 shrink-0 rounded-md" />)}</div>
    <div role="status" className="min-h-28 p-3 text-sm text-muted-foreground">Loading {label} editor…</div>
  </div>;
}
