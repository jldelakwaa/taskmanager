"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Clock3, Plus, Table2 } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { dayTaskTime, dayTimeline, plannedOnDate } from "@/lib/workspace-client";
import { cn } from "@/lib/utils";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { TaskStatus } from "./task-views";
import { HolidaySummary } from "./calendar-holidays";
import type { Holiday } from "@/lib/ph-holidays.mjs";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PriorityLabel } from "./ui/priority-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function CalendarDayDialog({ date, onDate, tasks, holidays, onClose, onEdit, onNew, onReport }: {
  date: string; onDate: (date: string) => void; tasks: Task[]; holidays: Holiday[];
  onClose: () => void; onEdit: (task: Task) => void; onNew: (date: string) => void; onReport: (date: string) => void;
}) {
  const { directory, saving } = useWorkspaceData();
  const [view, setView] = useState("table");
  const [sort, setSort] = useState<{ key: "time" | "title"; descending: boolean }>({ key: "time", descending: false });
  const timeline = useRef<HTMLDivElement>(null);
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
    const next = new Date(date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + delta); onDate(next.toISOString().slice(0, 10));
  }
  function sortBy(key: "time" | "title") { setSort(previous => ({ key, descending: previous.key === key && !previous.descending })); }
  const SortIcon = sort.descending ? ArrowDown : ArrowUp;
  const cards = (items: Task[], label: string) => items.length > 0 && <section aria-label={label} className="space-y-2">
    <h3 className="text-sm font-semibold">{label}</h3>
    {items.map(task => <Button key={task.id} variant="outline" className="h-auto min-h-10 w-full justify-start py-2 text-left whitespace-normal" onClick={() => onEdit(task)}><span className="min-w-0 wrap-anywhere">{task.title}<span className="block text-xs font-normal text-muted-foreground">{member(task)} · {task.project}</span></span></Button>)}
  </section>;
  return <FormDialog title={new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(new Date(date + "T12:00:00Z"))} closeLabel="Close day tasks" busy={saving} onClose={onClose} className="sm:max-w-4xl">
    <div className="space-y-4">
      <div className="flex min-w-0 items-center justify-center gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Previous day" title="Previous day" onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
          <Input type="date" className="w-40 min-w-0" aria-label="Day details date" value={date} onChange={event => { const next = event.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(next) && Number.isFinite(Date.parse(next))) onDate(next); }} />
          <Button variant="ghost" size="icon" aria-label="Next day" title="Next day" onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
        </div>

      </div>
      <HolidaySummary date={date} holidays={holidays} />
      <Tabs value={view} onValueChange={setView}>
        <TabsList aria-label="Day task view"><TabsTrigger value="table"><Table2 aria-hidden="true" />Table</TabsTrigger><TabsTrigger value="timeline"><Clock3 aria-hidden="true" />Timeline</TabsTrigger></TabsList>
        <TabsContent value="table" className="min-w-0">
          <Table className="min-w-[620px]" containerProps={{ role: "region", "aria-label": "Day tasks table", tabIndex: 0 }}>
            <TableHeader><TableRow>
              <TableHead aria-sort={sort.key === "time" ? sort.descending ? "descending" : "ascending" : "none"}><Button variant="ghost" className="px-0" onClick={() => sortBy("time")}>Time{sort.key === "time" && <SortIcon aria-hidden="true" />}</Button></TableHead>
              <TableHead aria-sort={sort.key === "title" ? sort.descending ? "descending" : "ascending" : "none"}><Button variant="ghost" className="px-0" onClick={() => sortBy("title")}>Task{sort.key === "title" && <SortIcon aria-hidden="true" />}</Button></TableHead>
              <TableHead>Assignee</TableHead><TableHead>Priority</TableHead><TableHead>Status</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map(task => <TableRow key={task.id}>
              <TableCell className="whitespace-nowrap">{dayTaskTime(task, date)}</TableCell>
              <TableCell className="min-w-48 max-w-72"><Button variant="link" className="h-auto justify-start px-0 text-left text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button><p className="text-xs text-muted-foreground wrap-anywhere">{task.project}</p></TableCell>
              <TableCell className="max-w-40 whitespace-normal wrap-anywhere">{member(task)}</TableCell><TableCell><PriorityLabel priority={task.priority} /></TableCell><TableCell><TaskStatus status={task.status} /></TableCell>
            </TableRow>)}{!rows.length && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">No tasks for this day.</TableCell></TableRow>}</TableBody>
          </Table>
        </TabsContent>
        <TabsContent value="timeline" className="min-w-0 space-y-4">
          {cards(allDay, "All day")}{cards(dueOnly, "Due today")}
          {!slots.length && <p className="text-sm text-muted-foreground">No timed tasks for this day.</p>}
          <div ref={timeline} role="region" aria-label="Hourly task timeline" tabIndex={0} className="max-h-[50dvh] overflow-auto rounded-lg border border-border">
            <div className="relative h-[1440px] min-w-0">
              {Array.from({ length: 24 }, (_, hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 flex border-t border-border" style={{ top: hour * 60 }}><span className="w-14 shrink-0 bg-card px-1 text-xs text-muted-foreground">{String(hour).padStart(2, "0")}:00</span></div>)}
              <div className="absolute inset-y-0 right-1 left-14">
                {slots.map(slot => <Button key={slot.task.id} variant="secondary" title={`${slot.task.title} · ${dayTaskTime(slot.task, date)} · ${member(slot.task)}`} aria-label={`${slot.task.title}, ${dayTaskTime(slot.task, date)}, ${member(slot.task)}`} className={cn("absolute flex-col items-start justify-start gap-0.5 overflow-hidden rounded-md border border-l-4 border-border px-2 py-1 text-left whitespace-normal", slot.task.status === "Done" ? "border-l-status-success" : "border-l-primary")} style={{ top: slot.top, height: slot.height, left: `${slot.column / slot.columns * 100}%`, width: `calc(${100 / slot.columns}% - 4px)` }} onClick={() => onEdit(slot.task)}>
                  {slot.height >= 60 && <span className="w-full text-xs leading-tight font-normal wrap-anywhere">{dayTaskTime(slot.task, date)}</span>}<span className="line-clamp-2 w-full text-xs wrap-anywhere">{slot.task.title}</span>{slot.height >= 80 && <span className="w-full truncate text-xs font-normal">{member(slot.task)}</span>}
                </Button>)}
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
    <FormDialogFooter spread><Button variant="ghost" size="icon" aria-label={`View report for ${date}`} title={`View report for ${date}`} onClick={() => onReport(date)}><CalendarDays aria-hidden="true" /></Button><Button disabled={saving} onClick={() => onNew(date)}><Plus aria-hidden="true" />New task</Button></FormDialogFooter>
  </FormDialog>;
}
