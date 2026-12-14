import type { ComponentProps } from "react";
import {LoaderCircle} from "lucide-react";
import { cn } from "@/lib/utils";

export function Checkbox({ className,pending=false,...props }: Omit<ComponentProps<"input">, "type"> & {pending?:boolean}) {
  const input=<input {...props} aria-busy={pending || props["aria-busy"]} type="checkbox" className={cn("size-4 shrink-0 cursor-pointer rounded border border-input accent-primary outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",pending && "opacity-0",className)} />;
  return <span data-slot="checkbox-saving" className={cn("relative inline-flex size-4 shrink-0 items-center justify-center",pending && "has-[:focus-visible]:rounded has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2")}>{input}{pending && <LoaderCircle aria-hidden="true" className="pointer-events-none absolute inset-0 size-4 text-primary motion-safe:animate-spin" />} {pending && <span className="sr-only" role="status">Saving…</span>}</span>;
}
