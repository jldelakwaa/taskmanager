"use client";

import { createPortal } from "react-dom";
import { useState, useRef, useEffect, type PointerEvent } from "react";
import { GripVertical, LoaderCircle } from "lucide-react";
import { Button } from "./ui/button";

export type ProjectMove = (from: number, to: number) => void;

export function ProjectTaskGrip({
  title,
  index,
  count,
  disabled,
  pending,
  subtask,
  move,
  preview,
}: {
  title: string;
  index: number;
  count: number;
  disabled?: boolean;
  pending?: boolean;
  subtask?: boolean;
  move: ProjectMove;
  preview: (position: { from: number; to: number } | null) => void;
}) {
  const [held, setHeld] = useState(false);
  const floating = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    to: number;
    frame: number;
    x: number;
    y: number;
    locate: (y: number) => number;
  } | null>(null);
  const label = "Move " + title;
  useEffect(
    () => () => {
      if (drag.current) cancelAnimationFrame(drag.current.frame);
    },
    [],
  );

  function finish(commit: boolean) {
    const current = drag.current;
    if (!current) return;
    cancelAnimationFrame(current.frame);
    drag.current = null;
    setHeld(false);
    preview(null);
    if (commit && current.to !== index) move(index, current.to);
  }
  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || disabled) return;
    const button = event.currentTarget;
    const list = button.closest<HTMLElement>("[data-reorder-list]");
    const body = list || button.closest("tbody");
    const viewport = button.closest<HTMLElement>('[data-slot="table-container"], [data-slot="dialog-body"]');
    if (!body || !viewport) return;
    const rows = Array.from(body.children);
    if (rows.length !== count) return;
    // Only direct siblings can be destinations. A drop on another task cancels.
    function locate(y: number) {
      const box = body!.getBoundingClientRect();
      if (y < box.top || y > box.bottom) return index;
      const hit = rows.findIndex((row) => row.getBoundingClientRect().bottom > y);
      return hit < 0 ? rows.length - 1 : hit;
    }
    const state = {
      pointer: event.pointerId,
      to: index,
      frame: 0,
      x: event.clientX,
      y: event.clientY,
      locate,
    };
    drag.current = state;
    setHeld(true);
    button.setPointerCapture(event.pointerId);
    preview({ from: index, to: index });
    function track() {
      if (drag.current !== state || !viewport) return;
      const card = floating.current;
      if (card) {
        const x = Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, state.x - 18));
        const y = Math.max(
          8,
          Math.min(
            window.innerHeight - card.offsetHeight - 8,
            state.y - (event.pointerType === "touch" ? card.offsetHeight + 20 : card.offsetHeight / 2),
          ),
        );
        card.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        card.style.visibility = "visible";
      }
      const bounds = viewport.getBoundingClientRect();
      if (state.y < bounds.top + 45) viewport.scrollTop -= 8;
      else if (state.y > bounds.bottom - 28) viewport.scrollTop += 8;
      const to = locate(state.y);
      if (state.to !== to) {
        state.to = to;
        preview({ from: index, to });
      }
      state.frame = requestAnimationFrame(track);
    }
    state.frame = requestAnimationFrame(track);
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        title={label}
        aria-description="Drag to reorder, or use the up and down arrows. Home and End move to the first or last position."
        className="aria-disabled:cursor-default aria-disabled:opacity-50 shrink-0 touch-none cursor-grab text-muted-foreground active:cursor-grabbing"
        aria-disabled={disabled}
        aria-busy={pending || undefined}
        onPointerDown={start}
        onPointerMove={(event) => {
          if (drag.current?.pointer === event.pointerId) {
            drag.current.y = event.clientY;
            drag.current.x = event.clientX;
          }
        }}
        onPointerUp={(event) => {
          if (drag.current?.pointer === event.pointerId) {
            drag.current.to = drag.current.locate(event.clientY);
            finish(!disabled);
          }
        }}
        onLostPointerCapture={() => finish(false)}
        onPointerCancel={() => finish(false)}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "Escape") {
            finish(false);
            return;
          }
          const to = (
            { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: count - 1 } as Record<string, number>
          )[event.key];
          if (to === undefined) return;
          event.preventDefault();
          if (to >= 0 && to < count && to !== index) move(index, to);
        }}
      >
        {pending ? (
          <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
        ) : (
          <GripVertical aria-hidden />
        )}
      </Button>
      {held &&
        createPortal(
          <div
            ref={floating}
            data-slot="drag-preview"
            aria-hidden
            style={{ visibility: "hidden" }}
            className="pointer-events-none fixed left-0 top-0 z-[100] w-fit max-w-[min(22rem,90vw)] will-change-transform"
          >
            <div className="flex items-center gap-2 rounded-lg border border-primary bg-card px-3 py-2.5 text-card-foreground shadow-xl ring-2 ring-primary/15 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-150">
              <GripVertical className="size-4 shrink-0 text-primary" />
              <span className="line-clamp-2 text-sm font-medium wrap-anywhere">
                {subtask ? title.replace(/^subtask /, "") : title}
              </span>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
