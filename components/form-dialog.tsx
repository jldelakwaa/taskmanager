"use client";

import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

/** Shared form modal: preserve drafts and prevent dismissal during a save. */
export function FormDialog({ title, closeLabel, busy = false, onClose, children, className }: {
  title: string;
  closeLabel: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const previousFocus = useRef<HTMLElement | null>(null);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        aria-busy={busy}
        className={cn("max-h-[calc(100dvh-2rem)] overflow-y-auto border-border bg-card text-card-foreground", className)}
        onOpenAutoFocus={() => { previousFocus.current = document.activeElement as HTMLElement; }}
        onCloseAutoFocus={(event) => { event.preventDefault(); previousFocus.current?.focus(); }}
        onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
        onInteractOutside={(event) => { if (busy) event.preventDefault(); }}
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Button type="button" variant="ghost" size="icon" className="absolute right-3 top-3" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function FormDialogFooter({ children }: { children: ReactNode }) {
  return <DialogFooter className="flex-row flex-wrap justify-end border-t border-border pt-4">{children}</DialogFooter>;
}
