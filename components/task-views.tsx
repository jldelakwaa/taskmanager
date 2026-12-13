"use client";

import { useId, useMemo, useRef, useState, type ReactNode, type DragEvent } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, ChevronLeft, ChevronRight, CheckCheck, Circle, Clock3, List, SlidersHorizontal, Pause, Pencil, Plus, Search, Table2, X } from "lucide-react";
import { calendarWeekLayout, type CalendarSegment } from "@/lib/calendar-layout";
import { cn } from "@/lib/utils";
import { calendarDays, displayDate, STATUSES, type Status, type Task } from "@/lib/preview-tasks";
import { calendarDayClasses, HolidaySummary, HolidayStatus, usePhilippineHolidays } from "./calendar-holidays";
import { taskDeadline, sortTaskRows, type TaskSort, taskOnCalendarDate, calendarReschedule, returnTaskToTodo, taskInMonth, type CalendarDateMode } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { ArchivedTasks } from "./archived-tasks";
import { TaskDateNavigation } from "./task-date-navigation";
import { TaskCompletionCheckbox } from "./task-completion-checkbox";
import { TaskChecklist } from "./task-checklist";
import { FormField } from "./form-field";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PrioritySelect, PriorityLabel } from "./ui/priority-select";
import dynamic from "next/dynamic";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const CalendarDayDialog = dynamic(() => import("./calendar-day-dialog").then(module => module.CalendarDayDialog));

export type TaskView = "board" | "table" | "calendar" | "daily";
const statusIcons = { "To do": Circle, "In progress": Clock3, Done: CheckCheck, "On Hold": Pause };

const statusVariants = { "To do": "todo", "In progress": "progress", Done: "done", "On Hold": "hold" } as const;
const statusAccents = { "To do": "border-l-muted-foreground/50", "In progress": "border-l-primary", Done: "border-l-status-success", "On Hold": "border-l-status-warning" };

export function TaskStatus({ status }: { status: Status }) {
  const Icon = statusIcons[status];
  return <Badge variant={statusVariants[status]}><Icon aria-hidden="true" />{status}</Badge>;
}

function Priority({ task }: { task: Task }) {
  return <Badge variant="outline"><PriorityLabel priority={task.priority} /></Badge>;
}

function Assignee({ id, nameVisible = false }: { id: string; nameVisible?: boolean }) {
  const { directory } = useWorkspaceData();
  const member = directory.members.find(member => member.id === id);
  const name = member?.name || "Unassigned";
  return <div className="flex min-w-0 items-center gap-2" title={name}>
    <Avatar size="sm" aria-hidden="true"><AvatarFallback className="bg-secondary text-secondary-foreground">{member?.initials || "?"}</AvatarFallback></Avatar>
    <span className={nameVisible ? "text-sm wrap-anywhere" : "sr-only"}>{name}</span>
  </div>;
}

function Deadline({ task, today }: { task: Task; today: string }) {
  const deadline = taskDeadline(task, today);
  return <p className={cn("text-xs leading-relaxed", deadline === "overdue" ? "font-medium text-destructive" : "text-muted-foreground")}>
    {deadline === "overdue" ? "Overdue · " : deadline === "today" ? "Due today · " : "Due "}{task.dueDate}
  </p>;
}

export function TaskAssignmentShortcuts({ assignee, onAssignee }: { assignee: string; onAssignee: (value: string) => void }) {
  const { remote, role, userId } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  return <div className="flex flex-wrap gap-2" role="group" aria-label="Task assignment shortcuts">
      {userId && <Button className="px-3" variant={assignee === "__mine" ? "secondary" : "outline"} aria-pressed={assignee === "__mine"} onClick={() => onAssignee(assignee === "__mine" ? "all" : "__mine")}>My tasks</Button>}
      {canManage && <Button className="px-3" variant={assignee === "__unassigned" ? "secondary" : "outline"} aria-pressed={assignee === "__unassigned"} onClick={() => onAssignee(assignee === "__unassigned" ? "all" : "__unassigned")}>Unassigned</Button>}
    </div>;
}

function UnfinishedTasksToggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return <Button type="button" variant={checked ? "secondary" : "outline"} aria-pressed={checked} title="Show unfinished tasks from previous months" onClick={() => onChange(!checked)}>Unfinished task</Button>;
}

export function TaskFilters({ assignmentActions, heading, count, view, onView, query, project, onProject, assignee, onAssignee, status, onStatus, deadline, onDeadline, onClear, calendarOnly = false, sticky = false, month, onMonth, today, archiveAccess = false, includeEarlier = true, onIncludeEarlier }: {
  assignmentActions?: ReactNode; includeEarlier?: boolean; onIncludeEarlier?: (value: boolean) => void;
  month?: string; today?: string; onMonth?: (month: string) => void; archiveAccess?: boolean;
  heading?: string; count: number; view: TaskView; onView: (view: TaskView) => void;
  query: string; onQuery: (value: string) => void; project: string; onProject: (value: string) => void;
  assignee: string; onAssignee: (value: string) => void; status: string; onStatus: (value: string) => void;
  deadline: string; onDeadline: (value: string) => void; onClear: () => void; calendarOnly?: boolean; sticky?: boolean;
}) {
  const { directory, tasks, remote, role } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const filterCount = [project, assignee, status, deadline].filter(value => value !== "all").length;
  const hasFilters = !!query || project !== "all" || assignee !== "all" || status !== "all" || deadline !== "all";
  const showAssignment = !month && view !== "calendar" && view !== "daily" && !!assignmentActions;
  return <>
    <div ref={toolbarRef} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-border bg-card px-3 py-2 sm:px-5", sticky && "sticky top-[calc(4.5rem+var(--workspace-page-heading-height,3.75rem))] z-10")}>
      {heading ? <h2 className="flex items-center gap-2 font-semibold">{heading}<Badge variant="secondary">{count}</Badge></h2> : <p role="status" className="sr-only text-sm text-muted-foreground sm:not-sr-only">{count} {count === 1 ? "task" : "tasks"}</p>}
      {!calendarOnly && <div role="group" aria-label="Task view" className="flex gap-1 rounded-lg bg-secondary p-1 sm:ml-auto">
        {([{ id: "table", label: "Table", icon: Table2 }, { id: "calendar", label: "Calendar", icon: CalendarDays }, { id: "daily", label: "Daily", icon: List }] as const).map(item => <Button key={item.id} className="gap-1 px-2 sm:gap-2 sm:px-3" variant={view === item.id ? "outline" : "ghost"} aria-pressed={view === item.id} onClick={() => onView(item.id)}><item.icon aria-hidden="true" className="hidden sm:inline" />{item.label}</Button>)}
      </div>}
    <Button variant={filterCount ? "secondary" : "outline"} className="gap-1 px-2 sm:px-3" aria-expanded={filtersOpen} aria-controls={filterId} onClick={() => {
      setFiltersOpen(value => !value);
      if (!filtersOpen) requestAnimationFrame(() => {
        const panel = filtersRef.current;
        const toolbar = toolbarRef.current;
        if (!panel || !toolbar) return;
        const gap = panel.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom - 12;
        if (gap < 0 || panel.getBoundingClientRect().bottom > innerHeight) window.scrollBy({ top: gap, behavior: "smooth" });
      });
    }}><SlidersHorizontal aria-hidden="true" className="hidden sm:inline" />Filters{filterCount > 0 && <Badge variant="outline">{filterCount}</Badge>}</Button>
    </div>
    <div hidden={!month && !hasFilters && !filtersOpen && !showAssignment} className="space-y-4 border-b border-border p-4 sm:p-5">
    {month && onMonth && today && <TaskDateNavigation leading={assignmentActions} beforeToday={onIncludeEarlier && <UnfinishedTasksToggle checked={includeEarlier} onChange={onIncludeEarlier} />} value={month} today={today} label="Task month" previousLabel="Previous task month" nextLabel="Next task month" onChange={onMonth} />}
    {showAssignment && assignmentActions}
    {hasFilters && <Button variant="ghost" onClick={onClear}><X aria-hidden="true" />Clear filters</Button>}
    <div ref={filtersRef} id={filterId} hidden={!filtersOpen}>
    <Button variant={view === "board" ? "secondary" : "ghost"} className="mb-3" onClick={() => onView("board")}>Board</Button>
    <div className="grid gap-3 min-[380px]:grid-cols-2 xl:grid-cols-4">
      <FormField label="Project"><NativeSelect aria-label="Filter by project" value={project} onChange={event => onProject(event.target.value)}>
        <option value="all">All projects</option>
        {Array.from(new Set([...directory.projects.map(project => project.name), ...tasks.map(task => task.project)])).sort().map(name => <option key={name} value={name}>{name}</option>)}
      </NativeSelect></FormField>
      {canManage && <FormField label="Assignee"><NativeSelect aria-label="Filter by team member" value={assignee} onChange={event => onAssignee(event.target.value)}>
        <option value="all">All team members</option>{remote && <><option value="__mine">My tasks</option><option value="__unassigned">Unassigned</option></>}{directory.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </NativeSelect></FormField>}
      <FormField label="Status"><NativeSelect aria-label="Filter by status" value={status} onChange={event => onStatus(event.target.value)}>
        <option value="all">All statuses</option>{STATUSES.map(status => <option key={status}>{status}</option>)}
      </NativeSelect></FormField>
      {remote && <FormField label="Deadline"><NativeSelect aria-label="Filter by deadline" value={deadline} onChange={event => onDeadline(event.target.value)}>
        <option value="all">All deadlines</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option>
      </NativeSelect></FormField>}
    </div>
    {archiveAccess && remote && canManage && <div className="mt-3 flex justify-end"><ArchivedTasks /></div>}
    </div>
  </div></>;
}

export function TaskBoard({ tasks, today, onEdit, onNew, onStatus, onUpdate }: {
  tasks: Task[]; today: string; onEdit: (task: Task) => void; onNew: (status: Status) => void; onStatus: (id: string, status: Status) => void; onUpdate?: (task: Task) => Promise<boolean>;
}) {
  const { saving, remote, role } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const newDisabled = saving;
  const [dropTarget, setDropTarget] = useState<Status | null>(null);
  return <div className="grid min-w-0 gap-4 bg-muted/50 p-4 sm:grid-cols-2 xl:grid-cols-4">
    {STATUSES.map(status => {
      const Icon = statusIcons[status];
      const items = tasks.filter(task => task.status === status);
      return <section key={status} aria-label={`${status} tasks`} className={cn("min-w-0 self-start space-y-3 rounded-xl border border-border bg-secondary/40 p-3", dropTarget === status && "ring-2 ring-ring")} onDragOver={event => { if (!saving) { event.preventDefault(); setDropTarget(status); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null); }} onDrop={event => {
        event.preventDefault();
        const id = event.dataTransfer.getData("text/plain");
        if (!saving && tasks.some(task => task.id === id)) onStatus(id, status);
        setDropTarget(null);
      }}>
        <div className="flex items-center gap-2"><Icon aria-hidden="true" className="size-4 text-muted-foreground" /><h3 className="text-sm font-medium">{status}</h3><Badge variant="outline">{items.length}</Badge>
          {canManage && status === "To do" && <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Add task to ${status}`} title={`Add task to ${status}`} disabled={newDisabled} onClick={() => onNew(status)}><Plus aria-hidden="true" /></Button>}
        </div>
        {items.map(task => <article key={task.id} className={cn("task-card min-w-0 space-y-3 rounded-lg border border-l-4 border-border bg-card p-3 text-card-foreground shadow-xs", statusAccents[task.status])} draggable={!saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDropTarget(null)}>
          <div className="flex min-w-0 items-center justify-between gap-2"><Badge variant="secondary" className="project-tag min-w-0 max-w-full shrink truncate" title={task.project}>{task.project}</Badge><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></div>
          <Button variant="link" className={cn("block h-auto min-h-9 w-full px-0 py-0 text-left text-sm font-semibold whitespace-normal text-foreground wrap-anywhere", task.status === "Done" && "text-muted-foreground")} onClick={() => onEdit(task)}>{task.title}</Button>
          <Assignee id={task.assignee} nameVisible />
          <TaskChecklist task={task} disabled={saving} onUpdate={onUpdate} />
          {remote && task.dueDate && <Deadline task={task} today={today} />}
          <div className="flex flex-wrap items-center justify-between gap-2"><Priority task={task} /><div className="min-w-0 flex-1 basis-32"><NativeSelect aria-label={`Status for ${task.title}`} disabled={saving} size="sm" value={task.status} onChange={event => onStatus(task.id, event.target.value as Status)}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect></div></div>
          {task.description && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere">{task.description}</p>}
          <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><span className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3" />{displayDate(task.date, today)}</span></div>
        </article>)}
        {canManage && status === "To do" && <Button variant="ghost" className="w-full" disabled={newDisabled} onClick={() => onNew(status)}><Plus aria-hidden="true" />Add task</Button>}
      </section>;
    })}
  </div>;
}

export function TasksTable({ tasks, today, onEdit, onUpdate, label = "Tasks table", order, onOrder }:  { tasks: Task[]; today: string; onEdit: (task: Task) => void; onUpdate?: (task: Task) => Promise<boolean>; label?: string; order?: TaskSort; onOrder?: (sort: TaskSort) => void }) {
  const { saving, remote, role } = useWorkspaceData();
  const [localSort, setLocalSort] = useState<TaskSort>(null);
  const sort = order === undefined ? localSort : order;
  const sorted = useMemo(() => sortTaskRows(tasks, sort), [tasks, sort]);
  const toggleSort = (key: "priority" | "deadline") => {
    const next = { key, descending: sort?.key === key ? !sort.descending : false };
    if (onOrder) onOrder(next); else setLocalSort(next);
  };
  return <div>
    <Table className="min-w-[850px]" containerProps={{ role: "region", "aria-label": label, tabIndex: 0 }}>
      <TableHeader className="bg-muted/50"><TableRow className="border-border">
        <TableHead scope="col" className="w-12 px-2"><span className="sr-only">Complete</span></TableHead>
        {["Task name", "Assignee", "Status"].map(label => <TableHead key={label} scope="col" className="px-4 text-muted-foreground">{label}</TableHead>)}
        {([{ key: "priority", label: "Priority" }, { key: "deadline", label: "Deadline" }] as const).map(column => {
          const active = sort?.key === column.key;
          const Icon = active ? sort.descending ? ArrowDown : ArrowUp : ArrowUpDown;
          return <TableHead key={column.key} scope="col" aria-sort={active ? sort.descending ? "descending" : "ascending" : "none"} className="px-4 text-muted-foreground"><Button variant="ghost" className="-ml-3" onClick={() => toggleSort(column.key)} aria-label={`Sort by ${column.label.toLowerCase()}`} title={column.key === "priority" ? "Toggle highest or lowest priority first" : "Toggle earliest or latest deadline first"}>{column.label}<Icon aria-hidden="true" /></Button></TableHead>;
        })}
        <TableHead scope="col" className="px-4 text-muted-foreground">Scheduled date</TableHead>
        <TableHead scope="col" className="sticky right-0 bg-card px-4 text-muted-foreground">Actions</TableHead>
      </TableRow></TableHeader>
      <TableBody>{sorted.map(task => <TableRow key={task.id} className="cursor-pointer border-border focus-visible:outline-2 focus-visible:outline-ring" tabIndex={0} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button,a,input,select,textarea")) onEdit(task); }} onKeyDown={event => { if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); onEdit(task); } }}>
        <TableCell className="w-12 px-2"><TaskCompletionCheckbox task={task} onUpdate={onUpdate} /></TableCell>
        <TableCell className="min-w-52 max-w-sm whitespace-normal p-4 wrap-anywhere"><Button variant="link" className="block h-auto min-h-9 w-full px-0 text-left font-medium whitespace-normal text-foreground" onClick={() => onEdit(task)}>{task.title}</Button><p className="mt-1 text-xs text-muted-foreground">{task.project}</p><TaskChecklist task={task} disabled={saving} onUpdate={onUpdate} /></TableCell>
        <TableCell className="min-w-36 p-4"><Assignee id={task.assignee} nameVisible /></TableCell>
        <TableCell className="min-w-44 p-4">{onUpdate ? <NativeSelect size="sm" aria-label={`Status for ${task.title}`} disabled={saving} value={task.status} onChange={event => void onUpdate({ ...task, status: event.target.value as Status })}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect> : <TaskStatus status={task.status} />}</TableCell><TableCell className="min-w-36 p-4">{onUpdate && (!remote || role === "Admin") ? <PrioritySelect className="h-8" aria-label={`Priority for ${task.title}`} disabled={saving} value={task.priority} onValueChange={priority => void onUpdate({ ...task, priority })} /> : <Priority task={task} />}</TableCell>
        <TableCell className="min-w-36 p-4">{task.dueDate ? <Deadline task={task} today={today} /> : <span className="text-xs text-muted-foreground">No deadline</span>}</TableCell>
        <TableCell className="p-4">{displayDate(task.date, today)}</TableCell>
        <TableCell className="sticky right-0 bg-card p-3"><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></TableCell>
      </TableRow>)}
      {!tasks.length && <TableRow><TableCell colSpan={8} className="h-40 p-6 text-center"><Search aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">No matching tasks</h3></TableCell></TableRow>}
      </TableBody>
    </Table>
  </div>;
}

export function TaskCalendar({ assignmentActions, includeEarlier, onIncludeEarlier, tasks, today, month, onMonth, onEdit, onReport, onReschedule, onNew }: {
  assignmentActions?: ReactNode; includeEarlier: boolean; onIncludeEarlier: (value: boolean) => void; onReschedule: (task: Task) => Promise<boolean>; onNew: (date: string) => void;
  tasks: Task[]; today: string; month: string; onMonth: (month: string) => void; onEdit: (task: Task) => void; onReport: (date: string) => void;
}) {
  const { directory, remote, role, saving, error: saveError } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dateMode, setDateMode] = useState<CalendarDateMode>("duration");
  const [move, setMove] = useState<{ before: Task; after: Task; target: string; mode: CalendarDateMode } | null>(null);
  const [moveError, setMoveError] = useState("");
  const calendar = useRef<HTMLDivElement>(null);
  const [scheduling, setScheduling] = useState<Task | null>(null);
  const [scheduleDate, setScheduleDate] = useState(today);
  const [mobileView, setMobileView] = useState<"agenda" | "month">("agenda");
  const monday = directory.settings.weekStartsOn === "Monday";
  const days = useMemo(() => calendarDays(month, monday), [month, monday]);
  const years = [...new Set([...days.map(day => day.date.slice(0, 4)), ...(selectedDay ? [selectedDay.slice(0, 4)] : [])])].sort().join(",");
  const holidays = usePhilippineHolidays(years);
  const tasksByDay = useMemo(() => new Map(days.map(day => [day.date, tasks.filter(task => taskOnCalendarDate(task, day.date, dateMode))])), [days, tasks, dateMode]);
  const weeks = useMemo(() => Array.from({ length: days.length / 7 }, (_, index) => {
    const week = days.slice(index * 7, index * 7 + 7);
    const segments = calendarWeekLayout(tasks, week.map(day => day.date), (task, date) => taskOnCalendarDate(task, date, dateMode));
    return { days: week, segments, lanes: Math.max(2, ...segments.map(segment => segment.lane + 1)) };
  }), [days, tasks, dateMode]);
  function segmentDate(segment: CalendarSegment, event: DragEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.max(0, Math.min(segment.length - 1, Math.floor((event.clientX - bounds.left) / (bounds.width / segment.length))));
    return segment.dates[index];
  }
  function eventBar(segment: CalendarSegment, floating: boolean) {
    const { task } = segment;
    return <Button key={task.id} variant="secondary" data-calendar-task={task.id} data-segment-start={segment.dates[0]} data-segment-end={segment.dates[segment.length - 1]} data-continuation-before={segment.continuesBefore || undefined} data-continuation-after={segment.continuesAfter || undefined}
      draggable={canManage && !saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.setData("text/calendar-source", segmentDate(segment, event)); event.dataTransfer.effectAllowed = "move"; }}
      onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => { event.stopPropagation(); dropOnDate(event, segmentDate(segment, event)); }}
      className={cn("z-10 flex h-8 min-w-0 justify-start gap-1 overflow-hidden border border-l-4 border-border px-2 py-1 text-left text-xs font-medium", statusAccents[task.status], floating ? "mx-1 self-start" : "absolute right-1 left-1", segment.continuesBefore && "rounded-l-none", segment.continuesAfter && "rounded-r-none", segment.dates.every(date => !date.startsWith(month.slice(0, 7))) && "opacity-40")}
      style={floating ? { gridColumn: `${segment.start + 1} / span ${segment.length}`, gridRow: segment.lane + 2 } : { top: `calc(3.25rem + ${segment.lane} * 2.25rem)` }} title={`${task.title} · ${task.date || task.dueDate}${task.endDate && task.endDate !== task.date ? ` – ${task.endDate}` : ""}`} onClick={() => onEdit(task)}>
      {segment.continuesBefore && <ChevronLeft aria-hidden="true" className="size-3 shrink-0" />}<span className="min-w-0 truncate">{dateMode !== "deadline" && task.time && <span className="mr-1">{task.time}</span>}{task.title}</span>{segment.continuesAfter && <ChevronRight aria-hidden="true" className="ml-auto size-3 shrink-0" />}
    </Button>;
  }
  function dropOnDate(event: DragEvent<HTMLElement>, date: string) {
    event.preventDefault(); if (!canManage || saving) return;
    const task = tasks.find(task => task.id === event.dataTransfer.getData("text/plain"));
    if (!task) return;
    try { const source = event.dataTransfer.getData("text/calendar-source") || task.date; setMoveError(""); setMove({ before: task, after: calendarReschedule(task, date, dateMode, today, source), target: date, mode: dateMode }); }
    catch { setMoveError("Unable to move this task. Open its details to change the date."); }
  }

  return <div className="space-y-4 p-4 sm:p-5">
    <h3 className="sr-only" aria-live="polite">{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(month + "T12:00:00"))}</h3>
    <TaskDateNavigation beforeToday={<UnfinishedTasksToggle checked={includeEarlier} onChange={onIncludeEarlier} />} leading={<div className="flex flex-wrap items-center gap-2">{assignmentActions}<div className="w-36"><NativeSelect size="button" aria-label="Calendar date mode" value={dateMode} onChange={event => setDateMode(event.target.value as CalendarDateMode)}><option value="start">Start dates</option><option value="duration">Duration</option><option value="deadline">Deadlines</option></NativeSelect></div></div>} actions={<HolidayStatus loading={holidays.loading} stale={holidays.stale} covered={holidays.covered} onRefresh={holidays.refresh} />} value={month} today={today} label="Calendar month" previousLabel="Previous month" nextLabel="Next month" onChange={onMonth} onToday={() => requestAnimationFrame(() => calendar.current?.querySelector('[aria-current="date"]')?.scrollIntoView({ block: "nearest", inline: "center" }))} />
    <div role="group" aria-label="Mobile calendar view" className="flex gap-1 rounded-lg bg-secondary p-1 sm:hidden">
      <Button variant={mobileView === "agenda" ? "outline" : "ghost"} aria-pressed={mobileView === "agenda"} onClick={() => setMobileView("agenda")}><List aria-hidden="true" />Agenda</Button>
      <Button variant={mobileView === "month" ? "outline" : "ghost"} aria-pressed={mobileView === "month"} onClick={() => setMobileView("month")}><CalendarDays aria-hidden="true" />Month</Button>
    </div>
    <div className="grid min-w-0 gap-4 xl:grid-cols-[13rem_minmax(0,1fr)]">
      <section aria-label="Calendar tasks" className="min-w-0 space-y-3 self-start rounded-lg border border-border bg-muted/30 p-3" onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => {
        event.preventDefault(); if (!canManage || saving) return;
        const task = tasks.find(item => item.id === event.dataTransfer.getData("text/plain"));
        if (!task || (!task.date && !task.time && task.status === "To do")) return;
        setMoveError(""); setMove({ before: task, after: returnTaskToTodo(task), target: "", mode: "duration" });
      }}>
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">To do</h3><Button variant="ghost" size="icon" disabled={saving} aria-label="Add task to To do" title="Add task to To do" onClick={() => onNew(today)}><Plus aria-hidden="true" /></Button></div>
        <div className="max-h-80 space-y-2 overflow-y-auto xl:max-h-[65dvh]">
          {tasks.filter(task => task.status === "To do" && (includeEarlier || taskInMonth(task, month, today, false))).map(task => <article key={task.id} draggable={canManage && !saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.setData("text/calendar-source", task.date); event.dataTransfer.effectAllowed = "move"; }} className={cn("space-y-2 rounded-lg border border-l-4 border-border bg-card p-3", statusAccents[task.status])}>
            <Button variant="link" className="h-auto w-full justify-start px-0 py-0 text-left text-sm whitespace-normal text-foreground wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>
            <p className="text-xs text-muted-foreground wrap-anywhere">{task.project} · {task.date || "Unscheduled"}</p>
            <div className="flex flex-wrap items-center justify-between gap-1"><TaskStatus status={task.status} />{canManage && <Button variant="ghost" size="icon" disabled={saving} aria-label={`Schedule ${task.title}`} title={`Schedule ${task.title}`} onClick={() => { setScheduling(task); setMoveError(""); setScheduleDate(dateMode === "deadline" ? task.dueDate || today : task.date || today); }}><CalendarDays aria-hidden="true" /></Button>}</div>
          </article>)}
          {!tasks.some(task => task.status === "To do" && (includeEarlier || taskInMonth(task, month, today, false))) && <p className="text-sm text-muted-foreground">No tasks to schedule.</p>}
        </div>
      </section>
      <div className="min-w-0">
    <div role="region" aria-label="Task agenda" className={cn("space-y-3 sm:hidden", mobileView !== "agenda" && "hidden")}>
      {days.filter(day => !day.outside).map(day => {
        const items = tasksByDay.get(day.date) || [];
        const dayHolidays = holidays.holidays.filter(holiday => holiday.date === day.date);
        if (!items.length && !dayHolidays.length && day.date !== today) return null;
        return <section key={day.date} aria-label={`Agenda for ${day.date}`} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button, a, input, select")) setSelectedDay(day.date); }} onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => dropOnDate(event, day.date)} className={cn("space-y-3 rounded-lg border border-t-2 border-border border-t-transparent p-3", calendarDayClasses(day.date, dayHolidays))}>
          <div className="flex min-w-0 items-center gap-1"><h4 className="min-w-0 text-sm font-semibold"><Button variant="ghost" className="h-auto px-1 py-2 whitespace-normal text-left" aria-label={`View tasks for ${day.date}`} onClick={() => setSelectedDay(day.date)}>{new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric" }).format(new Date(day.date + "T12:00:00"))}{day.date === today && " · Today"}</Button></h4><HolidaySummary date={day.date} holidays={dayHolidays} />{canManage && <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button>}<Button variant="ghost" size="icon" className={canManage ? "" : "ml-auto"} aria-label={`View report for ${day.date}`} title={`View report for ${day.date}`} onClick={() => onReport(day.date)}><CalendarDays aria-hidden="true" /></Button></div>
          {items.map(task => <div key={task.id} className={cn("space-y-2 rounded-md border border-l-4 border-border bg-card p-3", statusAccents[task.status])}>
            <Button variant="link" className="h-auto min-h-9 w-full justify-start px-0 text-left font-semibold text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>
            <p className="text-xs text-muted-foreground wrap-anywhere">{task.project}{task.time ? ` · ${task.time}` : ""}</p>
            <Assignee id={task.assignee} nameVisible /><TaskStatus status={task.status} />{task.dueDate && <Deadline task={task} today={today} />}
          </div>)}
          {!items.length && day.date === today && <p className="text-xs text-muted-foreground">No tasks scheduled.</p>}
        </section>;
      })}
      {!days.some(day => !day.outside && ((tasksByDay.get(day.date)?.length || 0) > 0 || holidays.holidays.some(holiday => holiday.date === day.date) || day.date === today)) && <p className="py-5 text-center text-sm text-muted-foreground">No scheduled tasks or visible holidays this month.</p>}

    </div>
    <div className={cn("space-y-4 sm:block", mobileView !== "month" && "hidden")}>
    <div ref={calendar} role="region" aria-label="Task calendar" tabIndex={0} className="overflow-x-auto rounded-lg border border-border">
      <div className="grid min-w-[700px] grid-cols-7">
        {(monday ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).map(day => <div key={day} data-weekday={day} className={cn("border-b border-border px-3 py-2 text-xs font-medium", day === "Sun" ? "bg-calendar-sunday text-destructive" : "bg-muted text-muted-foreground")}>{day}</div>)}
      </div>
      {weeks.map(week => <div key={week.days[0].date} role="group" aria-label={`Week of ${week.days[0].date}`} className="relative grid min-w-[700px] grid-cols-7" style={{ gridTemplateRows: `3.25rem repeat(${week.lanes}, 2.25rem) 2.5rem` }}>
        {week.days.map((day, index) => {
          const dayHolidays = holidays.holidays.filter(holiday => holiday.date === day.date);
          return <div key={day.date} role="group" aria-label={`Calendar day ${day.date}`} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button, a, input, select")) setSelectedDay(day.date); }} onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => dropOnDate(event, day.date)} style={{ gridColumn: index + 1, gridRow: "1 / -1" }} className={cn("group relative min-w-0 border-r border-b border-t-2 border-border border-t-transparent p-2", calendarDayClasses(day.date, dayHolidays), day.outside && "bg-muted/70 [&>[data-date-heading]]:opacity-40")}>
            <div data-date-heading className="flex min-w-0 items-center gap-1">
              <Button variant={day.date === today ? "default" : "ghost"} size="icon" aria-label={`View tasks for ${day.date}`} title={`View tasks for ${day.date}`} aria-current={day.date === today ? "date" : undefined} onClick={() => setSelectedDay(day.date)}>{day.day}</Button>
              <HolidaySummary date={day.date} holidays={dayHolidays} />
            </div>
            {week.segments.filter(segment => !segment.spanning && segment.start === index).map(segment => eventBar(segment, false))}
            {canManage && <div className="absolute right-1 bottom-1 flex justify-end"><Button variant="ghost" size="icon" className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button></div>}
          </div>;
        })}
        {week.segments.filter(segment => segment.spanning).map(segment => eventBar(segment, true))}
      </div>)}
    </div>
    </div>
      </div>
    </div>
    {selectedDay && <CalendarDayDialog date={selectedDay} onDate={setSelectedDay} tasks={tasks.filter(task => taskOnCalendarDate(task, selectedDay, dateMode))} holidays={holidays.holidays.filter(holiday => holiday.date === selectedDay)} onClose={() => setSelectedDay(null)} onEdit={onEdit} onUpdate={onReschedule} onNew={onNew} onReport={date => { setSelectedDay(null); onReport(date); }} />}
    {scheduling && <FormDialog title="Schedule task" closeLabel="Close scheduling" onClose={() => setScheduling(null)}>
      <p className="font-semibold wrap-anywhere">{scheduling.title}</p>
      <FormField label={dateMode === "deadline" ? "Deadline" : "Start date"}><Input type="date" aria-label="Schedule date" value={scheduleDate} onChange={event => setScheduleDate(event.target.value)} /></FormField>
      <FormDialogFooter><Button disabled={!scheduleDate} onClick={() => { try { setMove({ before: scheduling, after: calendarReschedule(scheduling, scheduleDate, dateMode, today), target: scheduleDate, mode: dateMode }); setScheduling(null); setMoveError(""); } catch { setMoveError("Choose a valid date."); } }}>Review schedule</Button></FormDialogFooter>
      {moveError && <p role="alert" className="text-sm text-destructive">{moveError}</p>}
    </FormDialog>}
    {moveError && !move && <p role="alert" className="text-sm text-destructive">{moveError}</p>}
    {move && <FormDialog title="Reschedule task" closeLabel="Close rescheduling" busy={saving} onClose={() => setMove(null)}>
      <p className="font-semibold wrap-anywhere">{move.before.title}</p>
      {!move.target ? <p className="text-sm">Return this task to To do and clear its schedule?</p> : <p className="text-sm">{move.mode === "deadline" ? "Deadline" : "Start"}: {move.mode === "deadline" ? move.before.dueDate || "Not set" : move.before.date || "Unscheduled"} → {move.mode === "deadline" ? (move.after.dueDate || "Not set") : (move.after.date || "Unscheduled")}</p>}
      {move.before.status !== move.after.status && <p className="text-sm">Status: {move.before.status} → {move.after.status}</p>}
      {move.mode !== "deadline" && move.after.endDate && <p className="text-sm">End: {move.after.endDate} {move.after.endTime}</p>}
      {moveError && <p role="alert" className="text-sm text-destructive">{saveError || moveError}</p>}
      <FormDialogFooter><Button pending={saving} pendingLabel="Rescheduling…" onClick={async () => { if (await onReschedule(move.after)) setMove(null); else setMoveError("Unable to reschedule. Reopen task details if the task has changed."); }}>Confirm reschedule</Button></FormDialogFooter>
    </FormDialog>}
  </div>;
}
