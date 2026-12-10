"use client";

import { useRef, useState } from "react";
import { CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Circle, Clock3, Flag, LayoutGrid, Pause, Pencil, Plus, Search, Table2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { calendarDays, displayDate, STATUSES, type Status, type Task } from "@/lib/preview-tasks";
import { taskDeadline } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormField } from "./form-field";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type TaskView = "board" | "table" | "calendar";
const statusIcons = { "To do": Circle, "In progress": Clock3, Done: CheckCheck, "On Hold": Pause };

export function TaskStatus({ status }: { status: Status }) {
  const Icon = statusIcons[status];
  return <Badge variant={status === "In progress" ? "default" : status === "Done" ? "secondary" : "outline"}><Icon aria-hidden="true" />{status}</Badge>;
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

export function TaskFilters({ heading, count, view, onView, query, onQuery, project, onProject, assignee, onAssignee, status, onStatus, deadline, onDeadline, onClear, calendarOnly = false }: {
  heading?: string; count: number; view: TaskView; onView: (view: TaskView) => void;
  query: string; onQuery: (value: string) => void; project: string; onProject: (value: string) => void;
  assignee: string; onAssignee: (value: string) => void; status: string; onStatus: (value: string) => void;
  deadline: string; onDeadline: (value: string) => void; onClear: () => void; calendarOnly?: boolean;
}) {
  const { directory, tasks, remote, role } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const hasFilters = !!query || project !== "all" || assignee !== "all" || status !== "all" || deadline !== "all";
  return <div className="space-y-4 border-b border-border p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      {heading ? <h2 className="flex items-center gap-2 font-semibold">{heading}<Badge variant="secondary">{count}</Badge></h2> : <p role="status" className="text-sm text-muted-foreground">{count} {count === 1 ? "task" : "tasks"}</p>}
      {!calendarOnly && <div role="group" aria-label="Task view" className="flex flex-wrap gap-1 rounded-lg bg-secondary p-1">
        {([{ id: "board", label: "Board", icon: LayoutGrid }, { id: "table", label: "Table", icon: Table2 }, { id: "calendar", label: "Calendar", icon: CalendarDays }] as const).map(item => <Button key={item.id} variant={view === item.id ? "outline" : "ghost"} aria-pressed={view === item.id} onClick={() => onView(item.id)}><item.icon aria-hidden="true" />{item.label}</Button>)}
      </div>}
    </div>
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
      <Input aria-label="Search task list" placeholder="Search tasks or projects…" className="pl-9" value={query} onChange={event => onQuery(event.target.value)} />
    </div>
    <div className="grid gap-3 min-[380px]:grid-cols-2 xl:grid-cols-4">
      <FormField label="Project"><NativeSelect aria-label="Filter by project" value={project} onChange={event => onProject(event.target.value)}>
        <option value="all">All projects</option>
        {Array.from(new Set([...directory.projects.map(project => project.name), ...tasks.map(task => task.project)])).sort().map(name => <option key={name} value={name}>{name}</option>)}
      </NativeSelect></FormField>
      {canManage && <FormField label="Assignee"><NativeSelect aria-label="Filter by team member" value={assignee} onChange={event => onAssignee(event.target.value)}>
        <option value="all">All team members</option>{directory.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
      </NativeSelect></FormField>}
      <FormField label="Status"><NativeSelect aria-label="Filter by status" value={status} onChange={event => onStatus(event.target.value)}>
        <option value="all">All statuses</option>{STATUSES.map(status => <option key={status}>{status}</option>)}
      </NativeSelect></FormField>
      {remote && <FormField label="Deadline"><NativeSelect aria-label="Filter by deadline" value={deadline} onChange={event => onDeadline(event.target.value)}>
        <option value="all">All deadlines</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option>
      </NativeSelect></FormField>}
    </div>
    {hasFilters && <Button variant="ghost" onClick={onClear}><X aria-hidden="true" />Clear filters</Button>}
  </div>;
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
        {items.map(task => <article key={task.id} className="task-card min-w-0 space-y-3 rounded-lg border border-border bg-card p-3 text-card-foreground shadow-xs" draggable={!saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDropTarget(null)}>
          <div className="flex min-w-0 items-center justify-between gap-2"><Badge variant="secondary" className="project-tag min-w-0 max-w-full shrink truncate" title={task.project}>{task.project}</Badge><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></div>
          <Button variant="link" className={cn("block h-auto min-h-9 w-full px-0 py-0 text-left font-medium whitespace-normal text-foreground wrap-anywhere", task.status === "Done" && "line-through")} onClick={() => onEdit(task)}>{task.title}</Button>
          {task.description && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere">{task.description}</p>}
          {remote && task.dueDate && <Deadline task={task} today={today} />}
          <div className="flex flex-wrap items-center justify-between gap-2"><Priority task={task} /><div className="min-w-0 flex-1 basis-32"><NativeSelect aria-label={`Status for ${task.title}`} disabled={saving} size="sm" value={task.status} onChange={event => onStatus(task.id, event.target.value as Status)}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect></div></div>
          <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><span className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3" />{displayDate(task.date, today)}</span><Assignee id={task.assignee} /></div>
        </article>)}
        {!items.length && <p className="py-5 text-center text-xs text-muted-foreground">No tasks in this status.</p>}
        {canManage && <Button variant="ghost" className="w-full" disabled={newDisabled} onClick={() => onNew(status)}><Plus aria-hidden="true" />Add task</Button>}
      </section>;
    })}
  </div>;
}

export function TasksTable({ tasks, today, onEdit }: { tasks: Task[]; today: string; onEdit: (task: Task) => void }) {
  const { remote, saving } = useWorkspaceData();
  return <div>
    <p className="border-b border-border px-4 py-3 text-xs text-muted-foreground sm:hidden">Swipe for task details. Actions stay on the right.</p>
    <Table className="min-w-[850px]" containerProps={{ role: "region", "aria-label": "Tasks table", tabIndex: 0 }}>
      <TableHeader className="bg-muted/50"><TableRow className="border-border">
        {["Task name", "Assignee", "Status", "Priority", "Scheduled date"].map(label => <TableHead key={label} scope="col" className="px-4 text-muted-foreground">{label}</TableHead>)}
        <TableHead scope="col" className="sticky right-0 bg-card px-4 text-muted-foreground">Actions</TableHead>
      </TableRow></TableHeader>
      <TableBody>{tasks.map(task => <TableRow key={task.id} className="border-border">
        <TableCell className="min-w-60 max-w-sm whitespace-normal p-4 wrap-anywhere"><Button variant="link" className="block h-auto min-h-9 w-full px-0 text-left font-medium whitespace-normal text-foreground" onClick={() => onEdit(task)}>{task.title}</Button><p className="mt-1 text-xs text-muted-foreground">{task.project}</p></TableCell>
        <TableCell className="min-w-40 p-4"><Assignee id={task.assignee} nameVisible /></TableCell>
        <TableCell className="p-4"><TaskStatus status={task.status} /></TableCell><TableCell className="p-4"><Priority task={task} /></TableCell>
        <TableCell className="p-4"><span>{displayDate(task.date, today)}</span>{remote && task.dueDate && <Deadline task={task} today={today} />}</TableCell>
        <TableCell className="sticky right-0 bg-card p-3"><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></TableCell>
      </TableRow>)}
      {!tasks.length && <TableRow><TableCell colSpan={6} className="h-40 p-6 text-center"><Search aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">No matching tasks</h3><p className="mt-1 text-muted-foreground">Try a different search or clear your filters.</p></TableCell></TableRow>}
      </TableBody>
    </Table>
  </div>;
}

export function TaskCalendar({ tasks, today, month, onMonth, onShift, onEdit, onReport }: {
  tasks: Task[]; today: string; month: string; onMonth: (month: string) => void; onShift: (direction: number) => void; onEdit: (task: Task) => void; onReport: (date: string) => void;
}) {
  const { directory } = useWorkspaceData();
  const calendar = useRef<HTMLDivElement>(null);
  const monday = directory.settings.weekStartsOn === "Monday";
  return <div className="space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold" aria-live="polite">{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(month + "T12:00:00"))}</h3>
      <div className="flex gap-1"><Button variant="outline" onClick={() => {
        onMonth(today.slice(0, 7) + "-01");
        requestAnimationFrame(() => calendar.current?.querySelector('[aria-current="date"]')?.scrollIntoView({ block: "nearest", inline: "center" }));
      }}>Today</Button><Button variant="ghost" size="icon" aria-label="Previous month" title="Previous month" onClick={() => onShift(-1)}><ChevronLeft aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label="Next month" title="Next month" onClick={() => onShift(1)}><ChevronRight aria-hidden="true" /></Button></div>
    </div>
    <p className="text-xs text-muted-foreground sm:hidden">Swipe to see the full week. Select a date to open its report.</p>
    <div ref={calendar} role="region" aria-label="Task calendar" tabIndex={0} className="overflow-x-auto rounded-lg border border-border">
      <div className="grid min-w-[700px] grid-cols-7">
        {(monday ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).map(day => <div key={day} className="border-b border-border bg-muted px-3 py-2 text-xs font-medium text-muted-foreground">{day}</div>)}
        {calendarDays(month, monday).map(day => <div key={day.date} className={cn("min-h-28 space-y-2 border-r border-b border-border p-2", day.outside && "bg-muted/50", day.date === today && "bg-secondary/50")}>
          <Button variant={day.date === today ? "default" : "ghost"} size="icon" aria-label={`View report for ${day.date}`} title={`View report for ${day.date}`} aria-current={day.date === today ? "date" : undefined} onClick={() => onReport(day.date)}>{day.day}</Button>
          {tasks.filter(task => task.date === day.date).map(task => <Button key={task.id} variant="secondary" className="block h-auto min-h-8 w-full px-2 py-1 text-left text-xs whitespace-normal wrap-anywhere" title={task.title} onClick={() => onEdit(task)}>{task.time && <span className="mr-1">{task.time}</span>}{task.title}</Button>)}
        </div>)}
      </div>
    </div>
  </div>;
}
