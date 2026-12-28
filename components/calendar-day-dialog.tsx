"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Clock3, Table2 } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { dayTaskTime, dayTimeline, plannedOnDate } from "@/lib/workspace-client";
import { BirthdaySummary, birthdaysOnDate } from "./calendar-birthdays";
import { taskColor } from "@/lib/task-colors";
import { cn } from "@/lib/utils";
import { snapTimelineMinute, timelineSelection } from "@/lib/timeline-selection";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { TaskStatus } from "./task-views";
import { HolidaySummary } from "./calendar-holidays";
import type { Holiday } from "@/lib/ph-holidays.mjs";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { TaskCompletionCheckbox } from "./task-completion-checkbox";
import { PriorityLabel } from "./ui/priority-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function CalendarDayDialog({ date, onDate, tasks, holidays, onClose, onEdit, onUpdate, onNew, onReport }: {
  date: string; onDate: (date: string) => void; tasks: Task[]; holidays: Holiday[];
  onClose: () => void; onEdit: (task: Task) => void; onUpdate: (task: Task, baseTask?:Task) => Promise<boolean>; onNew: (date: string, endDate?: string, time?: string, endTime?: string) => void; onReport: (date: string) => void;
}) {
  const { directory, saving } = useWorkspaceData();
  const [view, setView] = useState("table");
  const [sort, setSort] = useState<{ key: "time" | "title"; descending: boolean }>({ key: "time", descending: false });
  const timeline = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const selecting = useRef<{ anchor: number; current: number; pointer: number; originY: number; scrollTop: number } | null>(null);
  const [selection, setSelection] = useState<{ anchor: number; current: number } | null>(null);
  const pointerY = useRef(0), frame = useRef<number | null>(null), suppressClick = useRef(false);
  const selectedRange = selection ? timelineSelection(date, selection.anchor, selection.current) : null;
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);
  function clearSelection() {
    const pointer = selecting.current?.pointer;
    selecting.current = null; setSelection(null);
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (pointer !== undefined && canvas.current?.hasPointerCapture(pointer)) canvas.current.releasePointerCapture(pointer);
  }
  function updateSelection() {
    const active = selecting.current, node = canvas.current;
    if (!active || !node) return;
    if (Math.abs(pointerY.current - active.originY) < 3 && timeline.current?.scrollTop === active.scrollTop) return;
    const current = snapTimelineMinute(pointerY.current - node.getBoundingClientRect().top);
    if (current !== active.current) { selecting.current = { ...active, current }; setSelection(selecting.current); }
  }
  function scrollSelection() {
    const node = timeline.current;
    if (!selecting.current || !node) return;
    const bounds = node.getBoundingClientRect();
    const edge = pointerY.current < bounds.top + 32 ? pointerY.current - bounds.top - 32 : pointerY.current > bounds.bottom - 32 ? pointerY.current - bounds.bottom + 32 : 0;
    if (edge) node.scrollTop += Math.max(-16, Math.min(16, edge / 3));
    updateSelection(); frame.current = requestAnimationFrame(scrollSelection);
  }
  function beginSelection(event: ReactPointerEvent<HTMLDivElement>) {
    if (saving || event.button !== 0 || event.pointerType === "touch" || !event.currentTarget.contains(event.target as Node) || (event.target as HTMLElement).closest("button,a,input,[data-timeline-task]")) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left + 56) return;
    event.preventDefault(); event.currentTarget.focus({ preventScroll: true });
    const anchor = snapTimelineMinute(event.clientY - bounds.top, true);
    pointerY.current = event.clientY;
    selecting.current = { anchor, current: anchor, pointer: event.pointerId, originY: event.clientY, scrollTop: timeline.current?.scrollTop || 0 }; setSelection(selecting.current);
    event.currentTarget.setPointerCapture(event.pointerId); frame.current = requestAnimationFrame(scrollSelection);
  }
  function createTimedTask(anchor: number, current = anchor) {
    if (saving) return;
    const range = timelineSelection(date, anchor, current);
    onNew(date, range.endDate, range.time, range.endTime);
  }
  function finishSelection(event: ReactPointerEvent<HTMLDivElement>) {
    if (!selecting.current || event.pointerId !== selecting.current.pointer) return;
    pointerY.current = event.clientY; updateSelection();
    const active = selecting.current;
    clearSelection(); suppressClick.current = true;
    setTimeout(() => { suppressClick.current = false; }, 0);
    createTimedTask(active.anchor, active.current);
  }
  const slots = dayTimeline(tasks, date);
  const allDay = tasks.filter(task => !task.time && plannedOnDate(task, date));
  const dueOnly = tasks.filter(task => !plannedOnDate(task, date));
  const member = (task: Task) => directory.members.find(person => person.id === task.assignee)?.name || "Unassigned";
  const timeOrder = (task: Task) => !plannedOnDate(task, date) ? "99:99" : !task.time ? "" : task.date < date ? "00:00" : task.time;
  const rows = [...tasks].sort((a, b) => {
    const order = sort.key === "title" ? a.title.localeCompare(b.title) : timeOrder(a).localeCompare(timeOrder(b));
    return (order || a.title.localeCompare(b.title) || a.id.localeCompare(b.id)) * (sort.descending ? -1 : 1);
  });
  useEffect(() => {
    if (view === "timeline" && timeline.current) timeline.current.scrollTop = Math.max(0, (slots[0]?.top ?? 480) - 60);
  // Scroll to the day's first timed task only when switching day/view.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, view]);
  function shift(delta: number) {
    clearSelection();
    const next = new Date(date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + delta); onDate(next.toISOString().slice(0, 10));
  }
  function sortBy(key: "time" | "title") { setSort(previous => ({ key, descending: previous.key === key && !previous.descending })); }
  const SortIcon = sort.descending ? ArrowDown : ArrowUp;
  const cards = (items: Task[], label: string) => items.length > 0 && <section aria-label={label} className="space-y-2">
    <h3 className="text-sm font-semibold">{label}</h3>
    {items.map(task => <div key={task.id} className="flex min-w-0 items-center rounded-md border border-border bg-card px-1"><TaskCompletionCheckbox task={task} onUpdate={onUpdate} /><Button variant="ghost" className="h-auto min-h-10 min-w-0 flex-1 justify-start py-2 text-left whitespace-normal" onClick={() => onEdit(task)}><span className="min-w-0 wrap-anywhere">{task.title}<span className="block text-xs font-normal text-muted-foreground">{member(task)} · {task.project}</span></span></Button></div>)}
  </section>;
  return <FormDialog title={new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(new Date(date + "T12:00:00Z"))} closeLabel="Close day tasks" busy={saving} onClose={() => { clearSelection(); onClose(); }} onEscapeKeyDown={event => { if (selecting.current) { event.preventDefault(); clearSelection(); suppressClick.current = true; setTimeout(() => { suppressClick.current = false; }, 0); } }} className="sm:max-w-4xl">
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="icon" aria-label="Previous day" title="Previous day" onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
        <Button variant="ghost" size="icon" aria-label="Next day" title="Next day" onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
      </div>
      <HolidaySummary date={date} holidays={holidays} />
      <BirthdaySummary members={birthdaysOnDate(directory.members, date)} date={date} />
      <Tabs value={view} onValueChange={next => { clearSelection(); setView(next); }}>
        <TabsList variant="brand" aria-label="Day task view"><TabsTrigger value="table"><Table2 aria-hidden="true" />Table</TabsTrigger><TabsTrigger value="timeline"><Clock3 aria-hidden="true" />Timeline</TabsTrigger></TabsList>
        <TabsContent value="table" className="min-w-0">
          <Table className="min-w-[620px]" containerProps={{ role: "region", "aria-label": "Day tasks table", tabIndex: 0 }}>
            <TableHeader><TableRow>
              <TableHead className="w-12 px-2"><span className="sr-only">Complete</span></TableHead>
              <TableHead aria-sort={sort.key === "time" ? sort.descending ? "descending" : "ascending" : "none"}><Button variant="ghost" className="px-0" onClick={() => sortBy("time")}>Time{sort.key === "time" && <SortIcon aria-hidden="true" />}</Button></TableHead>
              <TableHead aria-sort={sort.key === "title" ? sort.descending ? "descending" : "ascending" : "none"}><Button variant="ghost" className="px-0" onClick={() => sortBy("title")}>Task{sort.key === "title" && <SortIcon aria-hidden="true" />}</Button></TableHead>
              <TableHead>Assignee</TableHead><TableHead>Priority</TableHead><TableHead>Status</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map(task => <TableRow key={task.id}>
              <TableCell className="w-12 px-2"><TaskCompletionCheckbox task={task} onUpdate={onUpdate} /></TableCell>
              <TableCell className="whitespace-nowrap">{dayTaskTime(task, date)}</TableCell>
              <TableCell className="min-w-48 max-w-72"><Button variant="link" className="h-auto justify-start px-0 text-left text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button><p className="text-xs text-muted-foreground wrap-anywhere">{task.project}</p></TableCell>
              <TableCell className="max-w-40 whitespace-normal wrap-anywhere">{member(task)}</TableCell><TableCell><PriorityLabel priority={task.priority} /></TableCell><TableCell><TaskStatus status={task.status} /></TableCell>
            </TableRow>)}{!rows.length && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">No tasks for this day.</TableCell></TableRow>}</TableBody>
          </Table>
        </TabsContent>
        <TabsContent value="timeline" className="min-w-0 space-y-4">
          {cards(allDay, "All day")}{cards(dueOnly, "Due today")}
          {!slots.length && <p className="text-sm text-muted-foreground">No timed tasks for this day.</p>}
          <div ref={timeline} role="region" aria-label="Hourly task timeline" tabIndex={0} className="max-h-[50dvh] overflow-auto rounded-lg border border-border">
            <div ref={canvas} tabIndex={0} aria-label="Select task hours" className="relative h-[1440px] min-w-0 touch-pan-y outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onPointerDown={beginSelection} onPointerMove={event => { if (selecting.current) { pointerY.current = event.clientY; updateSelection(); } }} onPointerUp={finishSelection}
              onPointerCancel={clearSelection} onLostPointerCapture={() => { if (selecting.current) clearSelection(); }}
              onClickCapture={event => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}>
              {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 flex border-t border-border" style={{ top: hour * 60 }}><Button variant="ghost" disabled={saving} aria-label={`Create task at ${String(hour).padStart(2, "0")}:00`} title={`Create task at ${String(hour).padStart(2, "0")}:00`} className="pointer-events-auto h-6 w-14 shrink-0 justify-start bg-card px-1 text-xs font-normal text-muted-foreground" onClick={() => createTimedTask(hour * 60)}>{String(hour).padStart(2, "0")}:00</Button></div>)}
              <div className="pointer-events-none absolute inset-y-0 right-1 left-14">
                {slots.map(slot => <div key={slot.task.id} data-timeline-task={slot.task.id} className={cn("pointer-events-auto absolute flex overflow-hidden rounded-md border border-l-4 border-border bg-secondary", slot.height >= 60 && "flex-col", taskColor(slot.task).classes)} style={{ ...taskColor(slot.task).style, top: slot.top, height: slot.height, left: `${slot.column / slot.columns * 100}%`, width: `calc(${100 / slot.columns}% - 4px)` }}>
                  <div className="flex shrink-0 items-center"><TaskCompletionCheckbox task={slot.task} onUpdate={onUpdate} />{slot.height >= 60 && <span className="min-w-0 text-xs leading-tight wrap-anywhere">{dayTaskTime(slot.task, date)}</span>}</div>
                  <Button variant="ghost" title={`${slot.task.title} · ${dayTaskTime(slot.task, date)} · ${member(slot.task)}`} aria-label={`${slot.task.title}, ${dayTaskTime(slot.task, date)}, ${member(slot.task)}`} className="h-auto min-h-0 min-w-0 flex-1 flex-col items-start justify-start gap-0.5 overflow-hidden rounded-none px-1 py-0.5 text-left whitespace-normal" onClick={() => onEdit(slot.task)}>
                    <span className="line-clamp-2 w-full text-xs wrap-anywhere">{slot.task.title}</span>{slot.height >= 80 && <span className="w-full truncate text-xs font-normal">{member(slot.task)}</span>}
                  </Button>
                </div>)}
              </div>
              {selectedRange && <div role="status" className="pointer-events-none absolute right-1 left-14 z-20 rounded-md border-2 border-primary bg-primary/15 px-2 py-1 text-xs font-medium text-foreground" style={{ top: selectedRange.start, height: selectedRange.end - selectedRange.start }}>{selectedRange.label}</div>}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
    <FormDialogFooter spread><Button variant="ghost" size="icon" aria-label={`View report for ${date}`} title={`View report for ${date}`} onClick={() => onReport(date)}><CalendarDays aria-hidden="true" /></Button><CreateButton item="Task" disabled={saving} onClick={() => onNew(date)} /></FormDialogFooter>
  </FormDialog>;
}
