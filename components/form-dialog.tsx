"use client";

import { Children, createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

const FooterHost = createContext<{ host: HTMLElement | null; busy: boolean }>({ host: null, busy: false });

/** Shared form modal: preserve drafts and prevent dismissal during a save. */
export function FormDialog({ title, closeLabel, busy = false, onClose, children, className, headerActions, fallbackFocus, onEscapeKeyDown }: {
  title: string;
  closeLabel: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  headerActions?: ReactNode;
  fallbackFocus?: () => HTMLElement | null;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
}) {
  const previousFocus = useRef<HTMLElement | null>(null);
  // Capture the trigger before React autoFocus moves into the new portal.
  const [openingFocus]=useState<HTMLElement | null>(()=>typeof document === "undefined" ? null : document.activeElement as HTMLElement);
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null);
  function close(){
    const target=fallbackFocus?.() || previousFocus.current;
    onClose();
    requestAnimationFrame(()=>{const dialogs=document.querySelectorAll('[role="dialog"][data-state="open"]'),top=dialogs[dialogs.length-1];if(target?.isConnected&&!target.matches(':disabled')&&(!top||top.contains(target)))target.focus();});
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        aria-busy={busy}
        className={cn("flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden border-0 bg-card p-0 text-card-foreground", className)}
        onOpenAutoFocus={() => { previousFocus.current = openingFocus; }}
        onCloseAutoFocus={(event) => { event.preventDefault(); const previous = previousFocus.current; (fallbackFocus?.() || (previous?.isConnected && !previous.matches(":disabled") ? previous : null))?.focus(); }}
        onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); onEscapeKeyDown?.(event); }}
        onInteractOutside={(event) => { if (busy) event.preventDefault(); }}
      >
        <DialogHeader className={cn("relative shrink-0 border-b border-primary/30 bg-primary pl-4 py-4 pr-16 sm:pl-6 text-left text-primary-foreground", headerActions && "pr-28")}>
          <DialogTitle>{title}</DialogTitle>
        <div className="absolute right-3 top-3 flex items-center gap-1">
          {headerActions}
        <Button type="button" variant="ghost" size="icon" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={close}>
          <X aria-hidden="true" />
        </Button>
        </div>
        </DialogHeader>
        <FooterHost value={{ host: footerHost, busy }}><div data-slot="dialog-body" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">{children}</div></FooterHost>
        <div ref={setFooterHost} data-slot="dialog-footer-host" className="shrink-0 empty:hidden" />
      </DialogContent>
    </Dialog>
  );
}

export function FormDialogFooter({ children, spread = false, controlsClassName }: { children?: ReactNode; spread?: boolean; controlsClassName?: string }) {
  const { host, busy } = useContext(FooterHost);
  const marker = useRef<HTMLSpanElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const generatedId = useId();
  // Portaled submit buttons retain their original native form owner and validation.
  useLayoutEffect(() => {
    const form = marker.current?.closest("form");
    if (!form || !footer.current) return;
    if (!form.id) form.id = `dialog-form-${generatedId}`;
    footer.current.querySelectorAll("button, input, select, textarea").forEach(control => control.setAttribute("form", form.id));
  });
  if (!Children.count(children)) return null;
  return <><span ref={marker} hidden />{host && createPortal(<DialogFooter ref={footer} className="flex-row flex-wrap justify-end border-t border-border bg-card px-4 py-4 sm:px-6"><fieldset disabled={busy} className={cn("flex min-w-0 flex-wrap items-end justify-end gap-2", spread && "w-full justify-between gap-4", controlsClassName)}>{children}</fieldset></DialogFooter>, host)}</>;
}
