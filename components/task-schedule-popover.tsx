"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { TimePicker } from "./ui/time-picker";

/** A small schedule editor shared by Table and Daily; saves through the normal versioned task handler. */
export function TaskSchedulePopover({ task, field, onUpdate, children }: {
  task: Task; field: "deadline" | "schedule"; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean>; children: ReactNode;
}) {
  const { saving, remote, role, directory, error: workspaceError } = useWorkspaceData();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [date, setDate] = useState(task.date);
  const [endDate, setEndDate] = useState(task.endDate || task.dueDate || "");
  const [time, setTime] = useState(task.time);
  const [endTime, setEndTime] = useState(task.endTime || "");
  const form = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // The draft and failure messages can push the anchor below the viewport.
  useLayoutEffect(() => {
    if (!failed || !open) return;
    const frame = requestAnimationFrame(() => {
      const anchor = trigger.current;
      if (!anchor) return;
      const bounds = anchor.getBoundingClientRect();
      if (bounds.bottom > window.innerHeight - 16 || bounds.top < 64)
        anchor.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [failed, open]);
  const initialEnd = task.endDate || task.dueDate || "";
  const label = field === "deadline" ? "end date" : "start date";
  const busy = pending || saving;
  if (!onUpdate || (remote && role !== "Admin")) return <span>{children}</span>;
  return <Popover open={open} onOpenChange={next => {
    if (busy) return;
    if (next) { setDate(task.date); setEndDate(initialEnd); setTime(task.time); setEndTime(task.endTime || ""); setFailed(false); }
    setOpen(next);
  }}>
    <PopoverTrigger asChild><Button ref={trigger} type="button" variant="ghost" className="h-auto min-h-9 justify-start px-0 text-left text-xs font-normal whitespace-normal hover:bg-transparent" disabled={busy} aria-label={`Edit ${label} for ${task.title}`} title={`Edit ${label} for ${task.title}`}>{children}</Button></PopoverTrigger>
    <PopoverContent aria-label={`Edit ${label}`} className="max-h-[calc(100dvh-2rem)] w-80 overflow-y-auto" updatePositionStrategy="always" sticky="always" collisionPadding={16} onOpenAutoFocus={event => {
      event.preventDefault(); form.current?.querySelector<HTMLInputElement>(`[name="${field === "deadline" ? "endDate" : "date"}"]`)?.focus();
    }} onInteractOutside={event => { if (busy) event.preventDefault(); }} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }}>
      <form ref={form} className="space-y-4" aria-label={`Edit ${label} for ${task.title}`} onSubmit={async event => {
        event.preventDefault(); if (busy) return;
        const target = event.currentTarget;
        const invalid = (name: string, message: string) => { const input = target.elements.namedItem(name) as HTMLInputElement; input.setCustomValidity(message); input.reportValidity(); };
        if (date && endDate && endDate < date) return invalid("endDate", "End date must be on or after start date.");
        if (time && endTime && `${endDate}T${endTime}` <= `${date}T${time}`) return invalid("endTime", "End must be after start.");
        setPending(true); setFailed(false);
        try {
          const saved = await onUpdate({ ...task, date, endDate, time, endTime, dueDate: endDate !== initialEnd ? endDate : task.dueDate || "" },task);
          if (saved) setOpen(false); else setFailed(true);
        } catch { setFailed(true); } finally { setPending(false); }
      }} onInput={event => {
        if (event.target instanceof HTMLInputElement) event.target.setCustomValidity("");
        for (const input of Array.from(form.current?.querySelectorAll("input") || [])) input.setCustomValidity("");
      }}>
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <FormField label="Start date"><Input type="date" name="date" value={date} disabled={busy} required={!!time || !!endTime} onChange={event => { const next = event.target.value; if (endDate === date) setEndDate(next); setDate(next); }} /></FormField>
          <FormField label="Start time"><TimePicker name="time" value={time} disabled={busy} required={!!endTime} onChange={event => setTime(event.target.value)} /></FormField>
          <FormField label="End date"><Input type="date" name="endDate" value={endDate} disabled={busy} required={!!time || !!endTime} onChange={event => setEndDate(event.target.value)} /></FormField>
          <FormField label="End time"><TimePicker name="endTime" value={endTime} disabled={busy} required={!!time} onChange={event => setEndTime(event.target.value)} /></FormField>
        </div>
        {failed && <p role="alert" className="text-sm text-destructive">{workspaceError || "Could not save the schedule. Try again."}</p>}
        <div className="flex items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{directory.settings.timezone || "Asia/Manila"}</span><Button type="submit" pending={pending} pendingLabel="Saving…" disabled={saving}>Save</Button></div>
      </form>
    </PopoverContent>
  </Popover>;
}
