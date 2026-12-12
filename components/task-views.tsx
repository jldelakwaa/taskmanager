"use client";

import { useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Circle, Clock3, Flag, List, SlidersHorizontal, Pause, Pencil, Plus, Search, Table2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { calendarDays, displayDate, STATUSES, type Status, type Task } from "@/lib/preview-tasks";
import { calendarDayClasses, HolidaySummary, HolidayStatus, usePhilippineHolidays } from "./calendar-holidays";
import { taskDeadline, sortTaskRows, type TaskSort, taskOnCalendarDate, rescheduleTask, type CalendarDateMode } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { ArchivedTasks } from "./archived-tasks";
import { FormField } from "./form-field";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type TaskView = "board" | "table" | "calendar" | "daily";
const statusIcons = { "To do": Circle, "In progress": Clock3, Done: CheckCheck, "On Hold": Pause };

const statusVariants = { "To do": "todo", "In progress": "progress", Done: "done", "On Hold": "hold" } as const;
const statusAccents = { "To do": "border-l-muted-foreground/50", "In progress": "border-l-primary", Done: "border-l-status-success", "On Hold": "border-l-status-warning" };

export function TaskStatus({ status }: { status: Status }) {
  const Icon = statusIcons[status];
  return <Badge variant={statusVariants[status]}><Icon aria-hidden="true" />{status}</Badge>;
}

function Priority({ task }: { task: Task }) {
  return <Badge variant="outline" className={task.priority === "High" ? "text-destructive" : undefined}><Flag aria-hidden="true" />{task.priority}</Badge>;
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

export function TaskFilters({ heading, count, view, onView, query, onQuery, project, onProject, assignee, onAssignee, status, onStatus, deadline, onDeadline, onClear, calendarOnly = false, sticky = false, month, onMonth, today, archiveAccess = false, includeEarlier = true, onIncludeEarlier }: {
  includeEarlier?: boolean; onIncludeEarlier?: (value: boolean) => void;
  month?: string; today?: string; onMonth?: (month: string) => void; archiveAccess?: boolean;
  heading?: string; count: number; view: TaskView; onView: (view: TaskView) => void;
  query: string; onQuery: (value: string) => void; project: string; onProject: (value: string) => void;
  assignee: string; onAssignee: (value: string) => void; status: string; onStatus: (value: string) => void;
  deadline: string; onDeadline: (value: string) => void; onClear: () => void; calendarOnly?: boolean; sticky?: boolean;
}) {
  const { directory, tasks, remote, role, userId } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const filterCount = [project, assignee, status, deadline].filter(value => value !== "all").length;
  const hasFilters = !!query || project !== "all" || assignee !== "all" || status !== "all" || deadline !== "all";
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
    <div className="space-y-4 border-b border-border p-4 sm:p-5">
    {month && onMonth && today && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Task month navigation">
      <Button variant="ghost" size="icon" aria-label="Previous task month" title="Previous task month" onClick={() => { const date = new Date(month + "T12:00:00Z"); date.setUTCMonth(date.getUTCMonth() - 1); onMonth(date.toISOString().slice(0, 7) + "-01"); }}><ChevronLeft aria-hidden="true" /></Button>
      <Input type="month" className="w-40" aria-label="Task month" value={month.slice(0, 7)} onChange={event => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) onMonth(event.target.value + "-01"); }} />
      <Button variant="ghost" size="icon" aria-label="Next task month" title="Next task month" onClick={() => { const date = new Date(month + "T12:00:00Z"); date.setUTCMonth(date.getUTCMonth() + 1); onMonth(date.toISOString().slice(0, 7) + "-01"); }}><ChevronRight aria-hidden="true" /></Button>
      {month.slice(0, 7) !== today.slice(0, 7) && <Button variant="outline" onClick={() => onMonth(today.slice(0, 7) + "-01")}>This month</Button>}
    </div>}
    <div className="flex flex-wrap items-center gap-2">
    <div className="relative min-w-0 flex-1 basis-48">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
      <Input aria-label="Search task list" placeholder="Search tasks or projects…" className="pl-9" value={query} onChange={event => onQuery(event.target.value)} />
    </div>

    {hasFilters && <Button variant="ghost" onClick={onClear}><X aria-hidden="true" />Clear filters</Button>}
    </div>
    {remote && <div className="flex flex-wrap gap-2" role="group" aria-label="Task assignment shortcuts">
      {userId && <Button variant={assignee === "__mine" ? "secondary" : "outline"} aria-pressed={assignee === "__mine"} onClick={() => onAssignee(assignee === "__mine" ? "all" : "__mine")}>My tasks</Button>}
      {canManage && <Button variant={assignee === "__unassigned" ? "secondary" : "outline"} aria-pressed={assignee === "__unassigned"} onClick={() => onAssignee(assignee === "__unassigned" ? "all" : "__unassigned")}>Unassigned</Button>}
    </div>}
    {month && onIncludeEarlier && <div className="flex flex-wrap items-center gap-3">
      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={includeEarlier} onChange={event => onIncludeEarlier(event.target.checked)} />Include earlier unfinished</label>
    </div>}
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

export function TaskBoard({ tasks, today, onEdit, onNew, onStatus }: {
  tasks: Task[]; today: string; onEdit: (task: Task) => void; onNew: (status: Status) => void; onStatus: (id: string, status: Status) => void;
}) {
  const { directory, saving, remote, role } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const newDisabled = saving || !directory.projects.some(project => !project.archived);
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
          {canManage && <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Add task to ${status}`} title={`Add task to ${status}`} disabled={newDisabled} onClick={() => onNew(status)}><Plus aria-hidden="true" /></Button>}
        </div>
        {items.map(task => <article key={task.id} className={cn("task-card min-w-0 space-y-3 rounded-lg border border-l-4 border-border bg-card p-3 text-card-foreground shadow-xs", statusAccents[task.status])} draggable={!saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDropTarget(null)}>
          <div className="flex min-w-0 items-center justify-between gap-2"><Badge variant="secondary" className="project-tag min-w-0 max-w-full shrink truncate" title={task.project}>{task.project}</Badge><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></div>
          <Button variant="link" className={cn("block h-auto min-h-9 w-full px-0 py-0 text-left text-sm font-semibold whitespace-normal text-foreground wrap-anywhere", task.status === "Done" && "text-muted-foreground")} onClick={() => onEdit(task)}>{task.title}</Button>
          <Assignee id={task.assignee} nameVisible />
          {remote && task.dueDate && <Deadline task={task} today={today} />}
          <div className="flex flex-wrap items-center justify-between gap-2"><Priority task={task} /><div className="min-w-0 flex-1 basis-32"><NativeSelect aria-label={`Status for ${task.title}`} disabled={saving} size="sm" value={task.status} onChange={event => onStatus(task.id, event.target.value as Status)}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect></div></div>
          {task.description && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere">{task.description}</p>}
          <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><span className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3" />{displayDate(task.date, today)}</span></div>
        </article>)}
        {canManage && <Button variant="ghost" className="w-full" disabled={newDisabled} onClick={() => onNew(status)}><Plus aria-hidden="true" />Add task</Button>}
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
        {["Task name", "Assignee", "Status"].map(label => <TableHead key={label} scope="col" className="px-4 text-muted-foreground">{label}</TableHead>)}
        {([{ key: "priority", label: "Priority" }, { key: "deadline", label: "Deadline" }] as const).map(column => {
          const active = sort?.key === column.key;
          const Icon = active ? sort.descending ? ArrowDown : ArrowUp : ArrowUpDown;
          return <TableHead key={column.key} scope="col" aria-sort={active ? sort.descending ? "descending" : "ascending" : "none"} className="px-4 text-muted-foreground"><Button variant="ghost" className="-ml-3" onClick={() => toggleSort(column.key)} aria-label={`Sort by ${column.label.toLowerCase()}`} title={column.key === "priority" ? "Toggle highest or lowest priority first" : "Toggle earliest or latest deadline first"}>{column.label}<Icon aria-hidden="true" /></Button></TableHead>;
        })}
        <TableHead scope="col" className="px-4 text-muted-foreground">Scheduled date</TableHead>
        <TableHead scope="col" className="sticky right-0 bg-card px-4 text-muted-foreground">Actions</TableHead>
      </TableRow></TableHeader>
      <TableBody>{sorted.map(task => <TableRow key={task.id} className="cursor-pointer border-border focus-visible:outline-2 focus-visible:outline-ring" tabIndex={0} onClick={event => { if (!(event.target as HTMLElement).closest("button,a,input,select,textarea")) onEdit(task); }} onKeyDown={event => { if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); onEdit(task); } }}>
        <TableCell className="min-w-52 max-w-sm whitespace-normal p-4 wrap-anywhere"><Button variant="link" className="block h-auto min-h-9 w-full px-0 text-left font-medium whitespace-normal text-foreground" onClick={() => onEdit(task)}>{task.title}</Button><p className="mt-1 text-xs text-muted-foreground">{task.project}</p></TableCell>
        <TableCell className="min-w-36 p-4"><Assignee id={task.assignee} nameVisible /></TableCell>
        <TableCell className="min-w-44 p-4">{onUpdate ? <NativeSelect size="sm" aria-label={`Status for ${task.title}`} disabled={saving} value={task.status} onChange={event => void onUpdate({ ...task, status: event.target.value as Status })}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect> : <TaskStatus status={task.status} />}</TableCell><TableCell className="min-w-36 p-4">{onUpdate && (!remote || role === "Admin") ? <NativeSelect size="sm" aria-label={`Priority for ${task.title}`} disabled={saving} value={task.priority} onChange={event => void onUpdate({ ...task, priority: event.target.value as Task["priority"] })}>{["High", "Medium", "Low"].map(priority => <option key={priority}>{priority}</option>)}</NativeSelect> : <Priority task={task} />}</TableCell>
        <TableCell className="min-w-36 p-4">{task.dueDate ? <Deadline task={task} today={today} /> : <span className="text-xs text-muted-foreground">No deadline</span>}</TableCell>
        <TableCell className="p-4">{displayDate(task.date, today)}</TableCell>
        <TableCell className="sticky right-0 bg-card p-3"><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></TableCell>
      </TableRow>)}
      {!tasks.length && <TableRow><TableCell colSpan={7} className="h-40 p-6 text-center"><Search aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">No matching tasks</h3></TableCell></TableRow>}
      </TableBody>
    </Table>
  </div>;
}

export function TaskCalendar({ tasks, today, month, onMonth, onShift, onEdit, onReport, onReschedule, onNew }: {
  onReschedule: (task: Task) => Promise<boolean>; onNew: (date: string) => void;
  tasks: Task[]; today: string; month: string; onMonth: (month: string) => void; onShift: (direction: number) => void; onEdit: (task: Task) => void; onReport: (date: string) => void;
}) {
  const { directory, remote, role, saving, error: saveError } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const [dateMode, setDateMode] = useState<CalendarDateMode>("duration");
  const [move, setMove] = useState<{ before: Task; after: Task; target: string; mode: CalendarDateMode } | null>(null);
  const [moveError, setMoveError] = useState("");
  const calendar = useRef<HTMLDivElement>(null);
  const [mobileView, setMobileView] = useState<"agenda" | "month">("agenda");
  const monday = directory.settings.weekStartsOn === "Monday";
  const days = useMemo(() => calendarDays(month, monday), [month, monday]);
  const years = [...new Set(days.map(day => day.date.slice(0, 4)))].sort().join(",");
  const [holidayScope, setHolidayScope] = useState("all");
  const holidays = usePhilippineHolidays(years, holidayScope !== "none");
  const tasksByDay = useMemo(() => new Map(days.map(day => [day.date, tasks.filter(task => taskOnCalendarDate(task, day.date, dateMode))])), [days, tasks, dateMode]);
  return <div className="space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold" aria-live="polite">{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(month + "T12:00:00"))}</h3>
      <div className="flex gap-1"><Button variant="outline" onClick={() => {
        onMonth(today.slice(0, 7) + "-01");
        requestAnimationFrame(() => calendar.current?.querySelector('[aria-current="date"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
      }}>Today</Button><Button variant="ghost" size="icon" aria-label="Previous month" title="Previous month" onClick={() => onShift(-1)}><ChevronLeft aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label="Next month" title="Next month" onClick={() => onShift(1)}><ChevronRight aria-hidden="true" /></Button></div>
    </div>
    <div className="flex flex-wrap items-end gap-4">
      <FormField label="Calendar month"><Input type="month" aria-label="Calendar month" value={month.slice(0, 7)} onChange={event => { if (/^\d{4}-\d{2}$/.test(event.target.value)) onMonth(event.target.value + "-01"); }} /></FormField>
      <div className="w-full sm:w-64"><FormField label="Holidays"><NativeSelect aria-label="Holiday display" value={holidayScope} onChange={event => setHolidayScope(event.target.value)}><option value="all">All holidays and observances</option><option value="national">National holidays only</option><option value="none">Hide holidays</option></NativeSelect></FormField></div>
      <div className="w-full sm:w-44"><FormField label="Show by"><NativeSelect aria-label="Calendar date mode" value={dateMode} onChange={event => setDateMode(event.target.value as CalendarDateMode)}><option value="start">Start dates</option><option value="duration">Duration</option><option value="deadline">Deadlines</option></NativeSelect></FormField></div>
      {holidayScope !== "none" && <HolidayStatus loading={holidays.loading} stale={holidays.stale} covered={holidays.covered} onRefresh={holidays.refresh} />}
    </div>
    <div role="group" aria-label="Mobile calendar view" className="flex gap-1 rounded-lg bg-secondary p-1 sm:hidden">
      <Button variant={mobileView === "agenda" ? "outline" : "ghost"} aria-pressed={mobileView === "agenda"} onClick={() => setMobileView("agenda")}><List aria-hidden="true" />Agenda</Button>
      <Button variant={mobileView === "month" ? "outline" : "ghost"} aria-pressed={mobileView === "month"} onClick={() => setMobileView("month")}><CalendarDays aria-hidden="true" />Month</Button>
    </div>
    <div role="region" aria-label="Task agenda" className={cn("space-y-3 sm:hidden", mobileView !== "agenda" && "hidden")}>
      {days.filter(day => !day.outside).map(day => {
        const items = tasksByDay.get(day.date) || [];
        const dayHolidays = holidayScope === "none" ? [] : holidays.holidays.filter(holiday => holiday.date === day.date && (holidayScope === "all" || ["regular", "special", "working"].includes(holiday.kind)));
        if (!items.length && !dayHolidays.length && day.date !== today) return null;
        return <section key={day.date} aria-label={`Agenda for ${day.date}`} className={cn("space-y-3 rounded-lg border border-t-2 border-border border-t-transparent p-3", calendarDayClasses(day.date, dayHolidays))}>
          <div className="flex min-w-0 items-center gap-1"><h4 className="shrink-0 text-sm font-semibold">{new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric" }).format(new Date(day.date + "T12:00:00"))}{day.date === today && " · Today"}</h4><HolidaySummary date={day.date} holidays={dayHolidays} />{canManage && <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving || !directory.projects.some(project => !project.archived)} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button>}<Button variant="ghost" size="icon" className={canManage ? "" : "ml-auto"} aria-label={`View report for ${day.date}`} title={`View report for ${day.date}`} onClick={() => onReport(day.date)}><CalendarDays aria-hidden="true" /></Button></div>
          {items.map(task => <div key={task.id} className={cn("space-y-2 rounded-md border border-l-4 border-border bg-card p-3", statusAccents[task.status])}>
            <Button variant="link" className="h-auto min-h-9 w-full justify-start px-0 text-left font-semibold text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>
            <p className="text-xs text-muted-foreground wrap-anywhere">{task.project}{task.time ? ` · ${task.time}` : ""}</p>
            <Assignee id={task.assignee} nameVisible /><TaskStatus status={task.status} />{task.dueDate && <Deadline task={task} today={today} />}
          </div>)}
          {!items.length && day.date === today && <p className="text-xs text-muted-foreground">No tasks scheduled.</p>}
        </section>;
      })}
      {!days.some(day => !day.outside && ((tasksByDay.get(day.date)?.length || 0) > 0 || (holidayScope !== "none" && holidays.holidays.some(holiday => holiday.date === day.date && (holidayScope === "all" || ["regular", "special", "working"].includes(holiday.kind)))) || day.date === today)) && <p className="py-5 text-center text-sm text-muted-foreground">No scheduled tasks or visible holidays this month.</p>}
      {tasks.some(task => !task.date) && <section aria-label="Unscheduled tasks" className="space-y-2 rounded-lg border border-border p-3"><h4 className="font-semibold">Unscheduled tasks</h4>{tasks.filter(task => !task.date).map(task => <Button key={task.id} variant="link" className="h-auto min-h-9 w-full justify-start px-0 text-left text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>)}</section>}
    </div>
    <div className={cn("space-y-4 sm:block", mobileView !== "month" && "hidden")}>
    <div ref={calendar} role="region" aria-label="Task calendar" tabIndex={0} className="overflow-x-auto rounded-lg border border-border">
      <div className="grid min-w-[700px] grid-cols-7">
        {(monday ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).map(day => <div key={day} data-weekday={day} className={cn("border-b border-border px-3 py-2 text-xs font-medium", day === "Sun" ? "bg-calendar-sunday text-destructive" : "bg-muted text-muted-foreground")}>{day}</div>)}
        {days.map(day => {
          const dayHolidays = holidayScope === "none" ? [] : holidays.holidays.filter(holiday => holiday.date === day.date && (holidayScope === "all" || ["regular", "special", "working"].includes(holiday.kind)));
          return <div key={day.date} role="group" aria-label={`Calendar day ${day.date}`} onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => {
            event.preventDefault(); if (!canManage || saving) return;
            const task = tasks.find(task => task.id === event.dataTransfer.getData("text/plain"));
            if (!task) return;
            try { const source = event.dataTransfer.getData("text/calendar-source") || task.date; setMoveError(""); setMove({ before: task, after: rescheduleTask(task, day.date, dateMode, source), target: day.date, mode: dateMode }); }
            catch { setMoveError("Unable to move this task. Open its details to change the date."); }
          }} className={cn("group relative min-h-36 space-y-2 border-r border-b border-t-2 border-border border-t-transparent p-2", day.outside && "bg-muted/50", calendarDayClasses(day.date, dayHolidays))}>
          <div className="flex min-w-0 items-center gap-1">
            <Button variant={day.date === today ? "default" : "ghost"} size="icon" aria-label={`View report for ${day.date}`} title={`View report for ${day.date}`} aria-current={day.date === today ? "date" : undefined} onClick={() => onReport(day.date)}>{day.day}</Button>
            <HolidaySummary date={day.date} holidays={dayHolidays} />
          </div>
          {(tasksByDay.get(day.date) || []).map(task => <Button key={task.id} variant="secondary" draggable={canManage && !saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.setData("text/calendar-source", day.date); event.dataTransfer.effectAllowed = "move"; }} className={cn("block h-auto min-h-8 w-full border border-l-4 border-border px-2 py-1 text-left text-xs whitespace-normal wrap-anywhere", statusAccents[task.status])} title={task.title} onClick={() => onEdit(task)}>{dateMode !== "deadline" && task.time && <span className="mr-1">{task.time}</span>}{task.title}</Button>)}
          {canManage && <div className="flex justify-end"><Button variant="ghost" size="icon" className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving || !directory.projects.some(project => !project.archived)} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button></div>}
        </div>;})}
      </div>
    </div>
    </div>
    {moveError && !move && <p role="alert" className="text-sm text-destructive">{moveError}</p>}
    {move && <FormDialog title="Reschedule task" closeLabel="Close rescheduling" busy={saving} onClose={() => setMove(null)}>
      <p className="font-semibold wrap-anywhere">{move.before.title}</p>
      <p className="text-sm">{move.mode === "deadline" ? "Deadline" : "Start"}: {move.mode === "deadline" ? move.before.dueDate || "Not set" : move.before.date || "Unscheduled"} → {move.mode === "deadline" ? move.after.dueDate : move.after.date}</p>
      {move.mode !== "deadline" && move.after.endDate && <p className="text-sm">End: {move.after.endDate} {move.after.endTime}</p>}
      {moveError && <p role="alert" className="text-sm text-destructive">{saveError || moveError}</p>}
      <FormDialogFooter><Button disabled={saving} aria-busy={saving} onClick={async () => { if (await onReschedule(move.after)) setMove(null); else setMoveError("Unable to reschedule. Reopen task details if the task has changed."); }}>Confirm reschedule</Button></FormDialogFooter>
    </FormDialog>}
  </div>;
}
