"use client";

import { Fragment, Suspense, useId, useMemo, useRef, useState, useEffect, type ReactNode, type RefObject, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Columns3, ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, RefreshCw, ChevronLeft, ChevronRight, CheckCheck, Circle, Clock3, List, SlidersHorizontal, Pause, Pencil, Plus, Search, Table2, X } from "lucide-react";
import { calendarWeekLayout, type CalendarSegment } from "@/lib/calendar-layout";
import { BirthdaySummary, birthdaysOnDate } from "./calendar-birthdays";
import { taskColor } from "@/lib/task-colors";
import { TaskAgingBadge, TaskScheduleRange } from "./task-schedule-range";
import { TaskStatusSelect, statusPillColors } from "./ui/task-status-select";
import { cn } from "@/lib/utils";
import { calendarDays, displayDate, STATUSES, type Status, type Task } from "@/lib/preview-tasks";
import { calendarDayClasses, HolidaySummary, HolidayStatus, usePhilippineHolidays } from "./calendar-holidays";
import { taskDeadline, sortTaskRows, type TaskSort, taskOnCalendarDate, calendarReschedule, returnTaskToTodo, taskInMonth, groupTasksByPhase, sortProjectTasks, type CalendarDateMode } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { ContentLoading } from "./loading-state";
import { TaskDateNavigation } from "./task-date-navigation";
import { TaskCompletionCheckbox } from "./task-completion-checkbox";
import { TaskChecklist } from "./task-checklist";
import { FormField } from "./form-field";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PrioritySelect, PriorityLabel, priorityPillColors } from "./ui/priority-select";
import dynamic from "next/dynamic";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const CalendarDayDialog = dynamic(() => import("./calendar-day-dialog").then(module => module.CalendarDayDialog));

export type TaskView = "board" | "table" | "calendar" | "daily";
const statusIcons = { "To do": Circle, "In progress": Clock3, Done: CheckCheck, "On Hold": Pause };

const statusVariants = { "To do": "todo", "In progress": "progress", Done: "done", "On Hold": "hold" } as const;


export function TaskStatus({ status }: { status: Status }) {
  const Icon = statusIcons[status];
  return <Badge variant={statusVariants[status]} className={statusPillColors[status]}><Icon aria-hidden="true" />{status}</Badge>;
}

function Priority({ task }: { task: Task }) {
  return <Badge variant="outline" className={priorityPillColors[task.priority]}><PriorityLabel priority={task.priority} /></Badge>;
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
  const text = `${deadline === "overdue" ? "Overdue · " : deadline === "today" ? "Due today · " : "Due "}${task.dueDate}`;
  return deadline === "overdue" ? <Badge variant="outline" className="border-destructive/25 bg-destructive/10 text-destructive">{text}</Badge> : deadline === "today" ? <Badge variant="outline" className="border-primary/25 bg-primary/10 text-task-blue-fg">{text}</Badge> : <span className="text-xs leading-relaxed text-muted-foreground">{text}</span>;
}

export function TaskAssignmentShortcuts({ assignee, onAssignee, projectPicker }: { assignee: string; onAssignee: (value: string) => void; projectPicker?: ReactNode }) {
  const { remote, role, userId } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  return <div className="flex flex-wrap gap-2" role="group" aria-label="Task assignment shortcuts">
      {userId && <Button className="px-3" variant={assignee === "__mine" ? "secondary" : "outline"} aria-pressed={assignee === "__mine"} onClick={() => onAssignee(assignee === "__mine" ? "all" : "__mine")}>My tasks</Button>}
      {!projectPicker && canManage && <Button className="px-3" variant={assignee === "__unassigned" ? "secondary" : "outline"} aria-pressed={assignee === "__unassigned"} onClick={() => onAssignee(assignee === "__unassigned" ? "all" : "__unassigned")}>Unassigned</Button>}
      {projectPicker}
    </div>;
}

export function UnfinishedTasksToggle({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return <Button type="button" variant={checked ? "secondary" : "outline"} aria-pressed={checked} title="Show unfinished tasks from previous months" onClick={() => onChange(!checked)}>Unfinished task</Button>;
}

export function TaskFilters({ refreshAction, actions, searchRef, assignmentActions, heading, count, view, onView, query, onQuery, project, onProject, assignee, onAssignee, status, onStatus, deadline, onDeadline, onClear, calendarOnly = false, sticky = false, month, onMonth, today, includeEarlier = true, onIncludeEarlier }: {
  searchRef?: RefObject<HTMLInputElement | null>;
  refreshAction?: ReactNode; actions?: ReactNode; assignmentActions?: ReactNode; includeEarlier?: boolean; onIncludeEarlier?: (value: boolean) => void;
  month?: string; today?: string; onMonth?: (month: string) => void;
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
  const tableMode = !calendarOnly && (view === "table" || view === "board");
  const filterCount = [project, status, deadline].filter(value => value !== "all").length + Number(!["all", "__mine", "__unassigned"].includes(assignee));
  const hasFilters = !!query || project !== "all" || assignee !== "all" || status !== "all" || deadline !== "all";
  return <>
    <div ref={toolbarRef} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-border bg-surface-toolbar px-3 py-2 sm:px-5", sticky && "sticky top-[var(--app-header-height,3rem)] z-10")}>
      {heading ? <h2 className="flex items-center gap-2 font-semibold">{heading}<Badge variant="secondary">{count}</Badge></h2> : <p role="status" className="sr-only text-sm text-muted-foreground sm:not-sr-only">{count} {count === 1 ? "task" : "tasks"}</p>}
      {!calendarOnly && <div role="group" aria-label="Task view" className="ml-auto flex gap-0.5 rounded-lg bg-secondary p-1 max-sm:w-full sm:gap-1">
        {([{ id: "table", label: "Table", icon: Table2 }, { id: "daily", label: "Daily", icon: List }, { id: "calendar", label: "Calendar", icon: CalendarDays }, { id: "board", label: "Board", icon: Columns3 }] as const).map(item => <Button key={item.id} className="gap-1 border border-transparent px-1 max-sm:grow sm:gap-2 sm:px-3" variant={view === item.id ? "default" : "ghost"} aria-pressed={view === item.id} onClick={() => onView(item.id)}><item.icon aria-hidden="true" className="hidden sm:inline" />{item.label}</Button>)}
      </div>}
    </div>
    {tableMode && month && onMonth && today && <div className="border-b border-border p-2 sm:p-3"><TaskDateNavigation leading={assignmentActions} beforeToday={onIncludeEarlier && <UnfinishedTasksToggle checked={includeEarlier} onChange={onIncludeEarlier} />} value={month} today={today} label="Task month" previousLabel="Previous task month" nextLabel="Next task month" onChange={onMonth} /></div>}
    {tableMode && <div role="toolbar" aria-label={view === "board" ? "Task board actions" : "Task table actions"} className="flex flex-wrap items-center justify-end gap-2 border-b border-border px-3 py-2 sm:px-5">
      <div className="relative min-w-0 basis-full max-w-none flex-1 sm:basis-0 sm:max-w-64"><Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" /><Input ref={searchRef} aria-label="Search tasks" placeholder="Search tasks…" className="pl-9" value={query} onChange={event => onQuery(event.target.value)} /></div>{hasFilters && <Button variant="ghost" size="icon" aria-label="Clear filters" title="Clear filters" onClick={onClear}><X aria-hidden="true" /></Button>}{refreshAction}{tableMode && <Button variant={filterCount ? "secondary" : "outline"} className="gap-1 px-2 sm:px-3" aria-expanded={filtersOpen} aria-controls={filterId} onClick={() => {
      setFiltersOpen(value => !value);
      if (!filtersOpen) requestAnimationFrame(() => {
        const panel = filtersRef.current;
        const toolbar = toolbarRef.current;
        if (!panel || !toolbar) return;
        const gap = panel.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom - 12;
        if (gap < 0 || panel.getBoundingClientRect().bottom > innerHeight) window.scrollBy({ top: gap, behavior: "smooth" });
      });
    }}><SlidersHorizontal aria-hidden="true" className="hidden sm:inline" />Filters{filterCount > 0 && <Badge variant="outline">{filterCount}</Badge>}</Button>}{view === "table" && actions}
    </div>}
    {tableMode && !month && assignmentActions}
    {tableMode && <div ref={filtersRef} id={filterId} hidden={!filtersOpen} className="border-b border-border px-3 py-2 sm:px-5">
    <div className="grid gap-3 min-[380px]:grid-cols-2 xl:grid-cols-4">
      <FormField label="Project"><NativeSelect aria-label="Filter by project" value={project} onChange={event => onProject(event.target.value)}>
        <option value="all">All projects</option>
        {directory.projects.map(item => <option key={item.id} value={remote ? item.id : item.name}>{item.name}</option>)}{!remote && Array.from(new Set(tasks.map(task => task.project))).filter(name => !directory.projects.some(item => item.name === name)).sort().map(name => <option key={name} value={name}>{name}</option>)}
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
    </div>}</>;
}

export function TaskBoard({ tasks, today, onEdit, onNew, onStatus, onUpdate }: {
  tasks: Task[]; today: string; onEdit: (task: Task) => void; onNew: (status: Status) => void; onStatus: (id: string, status: Status) => void; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean>;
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
        {items.map(task => <article key={task.id} style={taskColor(task).style} className={cn("task-card min-w-0 space-y-3 rounded-lg border border-l-4 border-border bg-card p-3 text-card-foreground shadow-xs", taskColor(task).classes)} draggable={!saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDropTarget(null)}>
          <div className="flex min-w-0 items-center justify-between gap-2"><Badge variant="secondary" className="project-tag min-w-0 max-w-full shrink truncate" title={task.project}>{task.project}</Badge><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></div>
          <Button variant="link" className={cn("block h-auto min-h-9 w-full px-0 py-0 text-left text-sm font-semibold whitespace-normal text-foreground wrap-anywhere", task.status === "Done" && "text-muted-foreground")} onClick={() => onEdit(task)}>{task.title}</Button>
          <Assignee id={task.assignee} nameVisible />
          <TaskChecklist task={task} disabled={saving} onUpdate={onUpdate} />
          {remote && task.dueDate && <Deadline task={task} today={today} />}
          <div className="flex flex-wrap items-center justify-between gap-2"><Priority task={task} /><div className="min-w-0 flex-1 basis-32"><NativeSelect aria-label={`Status for ${task.title}`} disabled={saving} size="sm" value={task.status} onChange={event => onStatus(task.id, event.target.value as Status)}>{STATUSES.map(status => <option key={status}>{status}</option>)}</NativeSelect></div></div>
          {task.description && <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground wrap-anywhere">{task.description}</p>}
          <div className="flex items-center justify-between gap-2 border-t border-border pt-3"><span className="flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays aria-hidden="true" className="size-3" />{displayDate(task.date, today)}</span></div>
        </article>)}
        {canManage && status === "To do" && <Button variant="ghost" className="w-full" disabled={newDisabled} onClick={() => onNew(status)} aria-label="Add task" title="Add task"><Plus aria-hidden="true" />Task</Button>}
      </section>;
    })}
  </div>;
}

export function TasksTable({ tasks, today, onEdit, onUpdate, label = "Tasks table", order, onOrder, scrollClassName, projectContext = false, groupByPhase = false, wbsNumbers, emptyLabel = "No matching tasks" }:    { tasks: Task[]; today: string; onEdit: (task: Task) => void; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean>; label?: string; order?: TaskSort; onOrder?: (sort: TaskSort) => void; scrollClassName?: string; projectContext?: boolean; groupByPhase?: boolean; wbsNumbers?: Record<string,string>; emptyLabel?: string }) {
  const { saving, remote, role } = useWorkspaceData();
  const [localSort, setLocalSort] = useState<TaskSort>(null);
  const sort = order === undefined ? localSort : order;
  const sorted = useMemo(() => {
    const rows=wbsNumbers ? sortProjectTasks(tasks,wbsNumbers) : sortTaskRows(tasks,sort || (groupByPhase ? {key:"wbs",descending:false} : null));
    return groupByPhase ? groupTasksByPhase(rows) : rows;
  }, [tasks, sort,groupByPhase,wbsNumbers]);
  const toggleSort = (key: "priority" | "schedule") => {
    const next = { key, descending: sort?.key === key ? !sort.descending : false };
    if (onOrder) onOrder(next); else setLocalSort(next);
  };
  return <div>
    <Table className={cn("md:min-w-[800px]", projectContext ? "min-w-[360px]" : [
      "max-md:block max-md:[&_thead]:block max-md:[&_tbody]:block max-md:[&_td[colspan]]:block max-md:[&_td[colspan]]:content-center",
      "max-md:[&_thead_tr]:relative max-md:[&_thead_tr]:flex max-md:[&_thead_tr]:items-center max-md:[&_thead_tr]:justify-between",
      "max-md:[&_th]:content-center max-md:[&_th]:px-2 max-md:[&_th]:text-xs max-md:[&_th_button]:m-0 max-md:[&_th_button]:px-1 max-md:[&_th_button]:text-xs",
      "max-md:[&_th:first-child]:sr-only max-md:[&_th:nth-child(3)]:sr-only max-md:[&_th:nth-child(4)]:sr-only max-md:[&_th:last-child]:sr-only max-md:[&_th:last-child]:left-1",
    ])} containerProps={{ role: "region", "aria-label": label, tabIndex: 0, className: scrollClassName }}>
      <TableHeader className={cn("bg-shell-header text-shell-header-foreground",scrollClassName && "sticky top-0 z-10")}><TableRow className="border-shell-header-foreground/15 hover:bg-transparent">
        <TableHead scope="col" className="w-12 px-2"><span className="sr-only">Complete</span></TableHead>
        {["Task name", "Assignee", "Status"].map(label => <TableHead key={label} scope="col" className={cn("px-4 font-semibold text-shell-header-foreground",projectContext && label !== "Task name" && "hidden md:table-cell")}>{label}</TableHead>)}
        {([{ key: "priority", label: "Priority" }, { key: "schedule", label: "Schedule" }] as const).map(column => {
          const active = sort?.key === column.key;
          const Icon = active ? sort.descending ? ArrowDown : ArrowUp : ArrowUpDown;
          return <TableHead key={column.key} scope="col" aria-sort={active ? sort.descending ? "descending" : "ascending" : "none"} className={cn("px-4 font-semibold text-shell-header-foreground",projectContext && "hidden md:table-cell")}>{wbsNumbers ? column.label : <Button variant="ghost" className="-ml-3 hover:bg-shell-header-foreground/10 hover:text-shell-header-foreground" onClick={() => toggleSort(column.key)} aria-label={`Sort by ${column.label.toLowerCase()}`} title={column.key === "priority" ? "Toggle highest or lowest priority first" : "Toggle earliest or latest end date first"}>{column.label}<Icon aria-hidden="true" /></Button>}</TableHead>;
        })}
        {projectContext && <TableHead scope="col" className="w-16 px-2 font-semibold text-shell-header-foreground">Aging</TableHead>}
        <TableHead scope="col" className="sticky right-0 bg-shell-header px-4 font-semibold text-shell-header-foreground">Actions</TableHead>
      </TableRow></TableHeader>
      <TableBody>{sorted.map((task,index) => <Fragment key={task.id}>{groupByPhase && (index===0 || sorted[index-1].phase!==task.phase) && <TableRow><TableCell colSpan={projectContext ? 8 : 7} className="bg-secondary px-3 py-2 font-medium text-secondary-foreground">{task.phase || "No phase"}</TableCell></TableRow>}<TableRow key={task.id} data-task-status={task.status} className={cn(!projectContext && "max-md:grid max-md:grid-cols-[2.25rem_minmax(0,1fr)_2.5rem] max-md:items-start max-md:gap-y-1 max-md:py-2 max-md:[&>td]:min-w-0 max-md:[&>td]:p-0 max-md:[&>td]:whitespace-normal max-md:[&>td:not(:first-child):not(:last-child)]:col-start-2 max-md:[&>td:last-child]:col-start-3 max-md:[&>td:last-child]:row-start-1 max-md:[&>td:first-child]:w-auto max-md:[&>td:first-child]:pt-1", "group/task-row cursor-pointer border-border hover:bg-surface-toolbar focus-within:bg-surface-toolbar focus-visible:bg-surface-toolbar focus-visible:outline-2 focus-visible:outline-ring")} tabIndex={0} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button,a,input,select,textarea")) onEdit(task); }} onKeyDown={event => { if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); onEdit(task); } }}>
        <TableCell className={cn("w-12 px-2",projectContext && "align-top pt-2")}><TaskCompletionCheckbox task={task} onUpdate={onUpdate} /></TableCell>
        <TableCell className={cn("min-w-48 max-w-sm whitespace-normal px-3 py-2 wrap-anywhere",projectContext && "min-w-0")}><div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1"><Button variant="link" className={cn("h-auto min-h-8 max-w-full px-0 text-left font-medium whitespace-normal text-foreground",projectContext && "items-start")} onClick={() => onEdit(task)}>{projectContext && (wbsNumbers?.[task.id] || task.wbs) && <span className="mt-0.5 mr-2 shrink-0 text-xs whitespace-nowrap tabular-nums text-muted-foreground">{wbsNumbers?.[task.id] || task.wbs}</span>}<span className="min-w-0">{task.title}</span></Button>{!projectContext && task.project && task.project !== "No project" && <><span aria-hidden="true" className="hidden text-muted-foreground md:inline">-</span><Badge variant="secondary" className="max-w-full rounded-full whitespace-normal wrap-anywhere">{task.project}</Badge></>}</div>{projectContext && <div className="mb-1 flex min-w-0 flex-col items-start gap-1 md:hidden">{onUpdate ? <TaskStatusSelect subtasks={task.subtasks} appearance="inline" label={`Status for ${task.title}`} disabled={saving} value={task.status} onValueChange={status=>void onUpdate({...task,status},task)} /> : <TaskStatus status={task.status} />}<TaskScheduleRange metrics={projectContext} wrap task={task} today={today} onUpdate={onUpdate} /></div>}<TaskChecklist alwaysVisible task={task} disabled={saving} onUpdate={onUpdate} wbsPrefix={projectContext ? wbsNumbers?.[task.id] || task.wbs : undefined} /></TableCell>
        <TableCell className={cn("min-w-32 px-3 py-2",projectContext && "hidden align-top md:table-cell")}><Assignee id={task.assignee} nameVisible /></TableCell>
        <TableCell className={cn("min-w-32 px-3 py-2",projectContext && "hidden align-top md:table-cell")}>{onUpdate ? <TaskStatusSelect subtasks={task.subtasks} appearance="inline" label={`Status for ${task.title}`} disabled={saving} value={task.status} onValueChange={status => void onUpdate({ ...task, status },task)} /> : <TaskStatus status={task.status} />}</TableCell><TableCell className={cn("min-w-32 px-3 py-2",projectContext && "hidden align-top md:table-cell")}>{onUpdate && (!remote || role === "Admin") ? <PrioritySelect appearance="inline" aria-label={`Priority for ${task.title}`} disabled={saving} value={task.priority} onValueChange={priority => void onUpdate({ ...task, priority },task)} /> : <span className="text-xs"><PriorityLabel priority={task.priority} /></span>}</TableCell>
        <TableCell className={cn("min-w-60 px-3 py-2",projectContext ? "hidden align-top md:table-cell" : "max-md:[&>div]:flex-wrap max-md:[&>div]:gap-x-1 max-md:[&>div]:gap-y-0")} onClick={event => event.stopPropagation()}><TaskScheduleRange metrics={projectContext} task={task} today={today} onUpdate={onUpdate} /></TableCell>
        {projectContext && <TableCell className="w-16 align-top px-2 pt-4"><TaskAgingBadge task={task} today={today} /></TableCell>}
        <TableCell className={cn("sticky right-0 bg-card px-3 py-2 group-hover/task-row:bg-surface-toolbar group-focus-within/task-row:bg-surface-toolbar",projectContext && "px-1 align-top pt-2 md:px-3")}><Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} title={`Edit ${task.title}`} disabled={saving} onClick={() => onEdit(task)}><Pencil aria-hidden="true" /></Button></TableCell>
      </TableRow></Fragment>)}
      {!tasks.length && <TableRow><TableCell colSpan={projectContext ? 8 : 7} className="h-40 p-6 text-center"><Search aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">{emptyLabel}</h3></TableCell></TableRow>}
      </TableBody>
    </Table>
  </div>;
}

export function TaskCalendar({ assignmentActions, includeEarlier, onIncludeEarlier, tasks, today, month, onMonth, onEdit, onReport, onReschedule, onNew }: {
  assignmentActions?: ReactNode; includeEarlier: boolean; onIncludeEarlier: (value: boolean) => void; onReschedule: (task: Task, baseTask?:Task) => Promise<boolean>; onNew: (date: string, endDate?: string, time?: string, endTime?: string) => void;
  tasks: Task[]; today: string; month: string; onMonth: (month: string) => void; onEdit: (task: Task) => void; onReport: (date: string) => void;
}) {
  const [rescheduling,setRescheduling]=useState(false);
  const { directory, remote, role, saving, refreshing, refresh, error: saveError } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [dateMode, setDateMode] = useState<CalendarDateMode>("duration");
  const [move, setMove] = useState<{ before: Task; after: Task; target: string; mode: CalendarDateMode } | null>(null);
  const [moveError, setMoveError] = useState("");
  const calendar = useRef<HTMLDivElement>(null);
  const [scheduling, setScheduling] = useState<Task | null>(null);
  const [scheduleDate, setScheduleDate] = useState(today);
  const [mobileView, setMobileView] = useState<"agenda" | "month">("month");
  const [poolOpen, setPoolOpen] = useState(false);
  const [gridHeight, setGridHeight] = useState(0);
  const [selection, setSelection] = useState<{ anchor: string; end: string } | null>(null);
  const selecting = useRef<{ anchor: string; end: string } | null>(null);
  const suppressClick = useRef(false);
  const selectionPointer = useRef<number | null>(null);
  const monday = directory.settings.weekStartsOn === "Monday";
  const days = useMemo(() => calendarDays(month, monday), [month, monday]);
  const years = [...new Set([...days.map(day => day.date.slice(0, 4)), ...(selectedDay ? [selectedDay.slice(0, 4)] : [])])].sort().join(",");
  const holidays = usePhilippineHolidays(years);
  const tasksByDay = useMemo(() => new Map(days.map(day => [day.date, tasks.filter(task => taskOnCalendarDate(task, day.date, dateMode))])), [days, tasks, dateMode]);
  const weeks = useMemo(() => Array.from({ length: days.length / 7 }, (_, index) => {
    const week = days.slice(index * 7, index * 7 + 7);
    const segments = calendarWeekLayout(tasks, week.map(day => day.date), (task, date) => taskOnCalendarDate(task, date, dateMode));
    return { days: week, segments, birthdayRow: week.some(day => birthdaysOnDate(directory.members, day.date).length) ? 1 : 0, lanes: Math.max(2, ...segments.map(segment => segment.lane + 1)) };
  }), [days, tasks, dateMode, directory.members]);
  useEffect(() => {
    const node = calendar.current; if (!node) return;
    const observer = new ResizeObserver(() => setGridHeight(node.getBoundingClientRect().height));
    observer.observe(node); return () => observer.disconnect();
  }, []);
  const visibleRows = gridHeight ? Math.max(0, Math.floor(((gridHeight - 28) / weeks.length - 56) / 26)) : 2;
  function pointerDate(event: ReactPointerEvent) {
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-calendar-week]");
    if (!element?.dataset.calendarWeek) return null;
    const rect = element.getBoundingClientRect(); const column = Math.min(6, Math.max(0, Math.floor((event.clientX - rect.left) / rect.width * 7)));
    const next = new Date(element.dataset.calendarWeek + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + column); return next.toISOString().slice(0, 10);
  }
  function beginRange(event: ReactPointerEvent, date: string, dateButton = false) {
    if (!event.currentTarget.contains(event.target as Node) || saving || event.button !== 0 || event.pointerType === "touch" || !dateButton && (event.target as HTMLElement).closest("button,a,input,select,label")) return;
    event.preventDefault(); calendar.current?.focus({ preventScroll: true }); selectionPointer.current = event.pointerId; selecting.current = { anchor: date, end: date }; setSelection(selecting.current); calendar.current?.setPointerCapture(event.pointerId);
  }
  function endRange(event: ReactPointerEvent) {
    const range = selecting.current; if (!range) return;
    selecting.current = null; setSelection(null); suppressClick.current = true;
    if (calendar.current?.hasPointerCapture(event.pointerId)) calendar.current.releasePointerCapture(event.pointerId);
    if (range.anchor === range.end) setSelectedDay(range.anchor);
    else onNew(range.anchor < range.end ? range.anchor : range.end, range.anchor < range.end ? range.end : range.anchor);
  }
  function segmentDate(segment: CalendarSegment, event: DragEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.max(0, Math.min(segment.length - 1, Math.floor((event.clientX - bounds.left) / (bounds.width / segment.length))));
    return segment.dates[index];
  }
  function eventBar(segment: CalendarSegment, floating: boolean, offset = 0) {
    const { task } = segment;
    return <Button key={task.id} variant="secondary" data-calendar-task={task.id} data-segment-start={segment.dates[0]} data-segment-end={segment.dates[segment.length - 1]} data-continuation-before={segment.continuesBefore || undefined} data-continuation-after={segment.continuesAfter || undefined}
      draggable={canManage && !saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.setData("text/calendar-source", segmentDate(segment, event)); event.dataTransfer.effectAllowed = "move"; }}
      onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => { event.stopPropagation(); dropOnDate(event, segmentDate(segment, event)); }}
      className={cn("z-10 flex h-6 min-w-0 justify-start gap-1 overflow-hidden border border-l-4 border-border px-2 py-1 text-left text-xs font-medium", taskColor(task).classes, floating ? "mx-1 self-start" : "absolute right-1 left-1", segment.continuesBefore && "rounded-l-none", segment.continuesAfter && "rounded-r-none", segment.dates.every(date => !date.startsWith(month.slice(0, 7))) && "opacity-40")}
      style={{ ...taskColor(task).style, ...(floating ? { gridColumn: `${segment.start + 1} / span ${segment.length}`, gridRow: segment.lane + offset + 2 } : { top: `calc(2rem - 2px + ${segment.lane + offset} * 1.625rem)` }) }} title={`${task.title} · ${task.date || task.dueDate}${task.endDate && task.endDate !== task.date ? ` – ${task.endDate}` : ""}`} onClick={() => onEdit(task)}>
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

  const taskPool = <section aria-label="Calendar tasks" className="flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden rounded-lg border border-border bg-muted/30 p-2" onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => {
        event.preventDefault(); if (!canManage || saving) return;
        const task = tasks.find(item => item.id === event.dataTransfer.getData("text/plain"));
        if (!task || (!task.date && !task.time && task.status === "To do")) return;
        setMoveError(""); setMove({ before: task, after: returnTaskToTodo(task), target: "", mode: "duration" });
      }}>
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">To do</h3><Button variant="ghost" size="icon" disabled={saving} aria-label="Add task to To do" title="Add task to To do" onClick={() => { setPoolOpen(false); onNew(today); }}><Plus aria-hidden="true" /></Button></div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {tasks.filter(task => task.status === "To do" && (includeEarlier || taskInMonth(task, month, today, false))).map(task => <article key={task.id} style={taskColor(task).style} draggable={canManage && !saving} onDragStart={event => { event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.setData("text/calendar-source", task.date); event.dataTransfer.effectAllowed = "move"; }} className={cn("space-y-2 rounded-lg border border-l-4 border-border bg-card p-3", taskColor(task).classes)}>
            <Button variant="link" className="h-auto w-full justify-start px-0 py-0 text-left text-sm whitespace-normal text-foreground wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>
            <p className="text-xs text-muted-foreground wrap-anywhere">{task.project} · {task.date || "Unscheduled"}</p>
            <div className="flex flex-wrap items-center justify-between gap-1"><TaskStatus status={task.status} />{canManage && <Button variant="ghost" size="icon" disabled={saving} aria-label={`Schedule ${task.title}`} title={`Schedule ${task.title}`} onClick={() => { setPoolOpen(false); setScheduling(task); setMoveError(""); setScheduleDate(dateMode === "deadline" ? task.dueDate || today : task.date || today); }}><CalendarDays aria-hidden="true" /></Button>}</div>
          </article>)}
          {!tasks.some(task => task.status === "To do" && (includeEarlier || taskInMonth(task, month, today, false))) && <p className="text-sm text-muted-foreground">No tasks to schedule.</p>}
        </div>
      </section>;
  return <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2 sm:p-3">
    <h3 className="sr-only" aria-live="polite">{new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(month + "T12:00:00"))}</h3>
    <TaskDateNavigation beforeToday={<div className="hidden sm:block"><UnfinishedTasksToggle checked={includeEarlier} onChange={onIncludeEarlier} /></div>} leading={<div className="hidden flex-wrap items-center gap-2 sm:flex">{assignmentActions}<div className="w-36"><NativeSelect size="button" aria-label="Calendar date mode" value={dateMode} onChange={event => setDateMode(event.target.value as CalendarDateMode)}><option value="start">Start dates</option><option value="duration">Duration</option><option value="deadline">Deadlines</option></NativeSelect></div></div>} actions={<><Button variant="ghost" size="icon" aria-label="Refresh data" title="Refresh data" aria-description="Refresh tasks and Philippine holidays" disabled={saving || refreshing || holidays.loading} onClick={() => { holidays.refresh(); void refresh(); }}><RefreshCw aria-hidden="true" className={refreshing || holidays.loading ? "motion-safe:animate-spin" : ""} /></Button><HolidayStatus loading={holidays.loading} stale={holidays.stale} covered={holidays.covered} /></>} value={month} today={today} label="Calendar month" previousLabel="Previous month" nextLabel="Next month" onChange={onMonth} onToday={() => requestAnimationFrame(() => calendar.current?.querySelector('[aria-current="date"]')?.scrollIntoView({ block: "nearest", inline: "center" }))} />
    <div className="shrink-0 sm:hidden">{assignmentActions}</div>
    <div role="group" aria-label="Mobile calendar view" className="flex shrink-0 items-center gap-1 rounded-lg bg-secondary p-0.5 sm:hidden">
      <Button variant="ghost" size="icon-sm" aria-label="To do" title="To do" onClick={() => setPoolOpen(true)}><List aria-hidden="true" /></Button>
      <Button aria-label="Agenda" title="Agenda" size="icon-sm" variant={mobileView === "agenda" ? "outline" : "ghost"} aria-pressed={mobileView === "agenda"} onClick={() => setMobileView("agenda")}><List aria-hidden="true" /></Button>
      <Button aria-label="Month" title="Month" size="icon-sm" variant={mobileView === "month" ? "outline" : "ghost"} aria-pressed={mobileView === "month"} onClick={() => setMobileView("month")}><CalendarDays aria-hidden="true" /></Button><div className="ml-auto w-32"><NativeSelect size="button" aria-label="Mobile calendar date mode" value={dateMode} onChange={event => setDateMode(event.target.value as CalendarDateMode)}><option value="start">Start dates</option><option value="duration">Duration</option><option value="deadline">Deadlines</option></NativeSelect></div>
    </div>
    <div className="grid min-h-0 min-w-0 flex-1 gap-2 xl:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="hidden min-h-0 flex-col overflow-hidden xl:flex">{taskPool}</div>
      <div className="flex min-h-0 min-w-0 flex-col">
    <div role="region" aria-label="Task agenda" className={cn("min-h-0 flex-1 space-y-3 overflow-y-auto sm:hidden", mobileView !== "agenda" && "hidden")}>
      {days.filter(day => !day.outside).map(day => {
        const items = tasksByDay.get(day.date) || [];
        const dayHolidays = holidays.holidays.filter(holiday => holiday.date === day.date);
        if (!items.length && !dayHolidays.length && !birthdaysOnDate(directory.members, day.date).length && day.date !== today) return null;
        return <section key={day.date} aria-label={`Agenda for ${day.date}`} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button, a, input, select")) setSelectedDay(day.date); }} onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => dropOnDate(event, day.date)} className={cn("space-y-3 rounded-lg border border-t-2 border-border border-t-transparent p-3", calendarDayClasses(day.date, dayHolidays))}>
          <div className="flex min-w-0 items-center gap-1"><h4 className="min-w-0 text-sm font-semibold"><Button variant="ghost" className="h-auto px-1 py-2 whitespace-normal text-left" aria-label={`View tasks for ${day.date}`} onClick={() => setSelectedDay(day.date)}>{new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric" }).format(new Date(day.date + "T12:00:00"))}{day.date === today && " · Today"}</Button></h4><HolidaySummary date={day.date} holidays={dayHolidays} />{canManage && <Button variant="ghost" size="icon" className="ml-auto" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button>}<Button variant="ghost" size="icon" className={canManage ? "" : "ml-auto"} aria-label={`View report for ${day.date}`} title={`View report for ${day.date}`} onClick={() => onReport(day.date)}><CalendarDays aria-hidden="true" /></Button></div>
          <BirthdaySummary members={birthdaysOnDate(directory.members, day.date)} date={day.date} />
          {items.map(task => <div key={task.id} style={taskColor(task).style} className={cn("space-y-2 rounded-md border border-l-4 border-border bg-card p-3", taskColor(task).classes)}>
            <Button variant="link" className="h-auto min-h-9 w-full justify-start px-0 text-left font-semibold text-foreground whitespace-normal wrap-anywhere" onClick={() => onEdit(task)}>{task.title}</Button>
            <p className="text-xs text-muted-foreground wrap-anywhere">{task.project}{task.time ? ` · ${task.time}` : ""}</p>
            <Assignee id={task.assignee} nameVisible /><TaskStatus status={task.status} />{task.dueDate && <Deadline task={task} today={today} />}
          </div>)}
          {!items.length && day.date === today && <p className="text-xs text-muted-foreground">No tasks scheduled.</p>}
        </section>;
      })}
      {!days.some(day => !day.outside && ((tasksByDay.get(day.date)?.length || 0) > 0 || holidays.holidays.some(holiday => holiday.date === day.date) || day.date === today)) && <p className="py-5 text-center text-sm text-muted-foreground">No scheduled tasks or visible holidays this month.</p>}

    </div>
    <div className={cn("flex min-h-0 flex-1 flex-col sm:flex", mobileView !== "month" && "hidden")}>
    <div ref={calendar} role="region" aria-label="Task calendar" tabIndex={0} onPointerMove={event => { if (!selecting.current) return; const date = pointerDate(event); if (date && date !== selecting.current.end) { selecting.current = { ...selecting.current, end: date }; setSelection(selecting.current); } }} onKeyDown={event => { if (event.key === "Escape" && selecting.current) { selecting.current = null; setSelection(null); suppressClick.current = true; if (selectionPointer.current !== null && calendar.current?.hasPointerCapture(selectionPointer.current)) calendar.current.releasePointerCapture(selectionPointer.current); } }} onPointerUp={endRange} onLostPointerCapture={() => { if (selecting.current) { selecting.current = null; setSelection(null); } }} onPointerCancel={() => { selecting.current = null; setSelection(null); }} onClickCapture={event => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
      <div className="grid h-7 shrink-0 grid-cols-7">
        {(monday ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).map(day => <div key={day} data-weekday={day} className={cn("border-b border-border px-3 py-2 text-xs font-medium", day === "Sun" ? "bg-calendar-sunday text-destructive" : "bg-muted text-muted-foreground")}>{day}</div>)}
      </div>
      <div className="grid min-h-0 flex-1" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0,1fr))` }}>
      {weeks.map(week => <div data-calendar-week={week.days[0].date} key={week.days[0].date} role="group" aria-label={`Week of ${week.days[0].date}`} className="relative grid min-h-0 min-w-0 grid-cols-7 overflow-hidden" style={{ gridTemplateRows: `2rem ${visibleRows ? `repeat(${Math.min(visibleRows, week.lanes + week.birthdayRow)}, 1.625rem)` : ""} minmax(0,1fr)` }}>
        {week.days.map((day, index) => {
          const dayHolidays = holidays.holidays.filter(holiday => holiday.date === day.date);
          const birthdays = birthdaysOnDate(directory.members, day.date);
          const taskRows = Math.max(0, visibleRows - week.birthdayRow);
          const extra = week.segments.filter(segment => segment.lane >= taskRows && segment.dates.includes(day.date)).length + (birthdays.length && !visibleRows ? 1 : 0);
          return <div key={day.date} role="group" aria-label={`Calendar day ${day.date}`} onPointerDown={event => beginRange(event, day.date)} onClick={event => { if (event.currentTarget.contains(event.target as Node) && !(event.target as HTMLElement).closest("button, a, input, select")) setSelectedDay(day.date); }} onDragOver={event => { if (canManage && !saving) event.preventDefault(); }} onDrop={event => dropOnDate(event, day.date)} style={{ gridColumn: index + 1, gridRow: "1 / -1" }} className={cn("group relative min-w-0 border-r border-b border-t-2 border-border border-t-transparent p-0.5 sm:px-1", calendarDayClasses(day.date, dayHolidays), day.outside && "bg-muted/70 [&>[data-date-heading]]:opacity-40", selection && day.date >= (selection.anchor < selection.end ? selection.anchor : selection.end) && day.date <= (selection.anchor < selection.end ? selection.end : selection.anchor) && "bg-primary/15 ring-2 ring-primary/40 ring-inset")}>
            <div data-date-heading className="flex min-w-0 items-center gap-1">
              <Button variant={day.date === today ? "default" : "ghost"} size="icon-xs" onPointerDown={event => { event.stopPropagation(); beginRange(event, day.date, true); }} aria-label={`View tasks for ${day.date}`} title={`View tasks for ${day.date}`} aria-current={day.date === today ? "date" : undefined} onClick={() => setSelectedDay(day.date)}>{day.day}{birthdays.length > 0 && <span aria-hidden="true" className="absolute bottom-0 size-1 rounded-full bg-task-purple-solid" />}</Button>
              <HolidaySummary date={day.date} holidays={dayHolidays} />
            </div>
            {birthdays.length > 0 && visibleRows > 0 && <div className="absolute right-1 left-1 top-[calc(2rem-2px)]"><BirthdaySummary members={birthdays} date={day.date} /></div>}
            {week.segments.filter(segment => !segment.spanning && segment.start === index && segment.lane < taskRows).map(segment => eventBar(segment, false, week.birthdayRow))}
            <div className="absolute right-0.5 bottom-0 left-0.5 flex min-w-0 items-center justify-end">{extra > 0 && <Button variant="ghost" className="mr-auto h-5 min-w-0 truncate px-0.5 text-xs" aria-label={`View more tasks for ${day.date}`} onClick={() => setSelectedDay(day.date)}><span>+{extra}</span><span className="hidden sm:inline">more</span></Button>}{canManage && <Button variant="ghost" size="icon-xs" className="hidden sm:inline-flex sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100" aria-label={`Add task on ${day.date}`} title={`Add task on ${day.date}`} disabled={saving} onClick={() => onNew(day.date)}><Plus aria-hidden="true" /></Button>}</div>
          </div>;
        })}
        {week.segments.filter(segment => segment.spanning && segment.lane < Math.max(0, visibleRows - week.birthdayRow)).map(segment => eventBar(segment, true, week.birthdayRow))}
      </div>)}
      </div>
    </div>
    </div>
      </div>
    </div>
    {poolOpen && <FormDialog title="To do" closeLabel="Close To do tasks" onClose={() => setPoolOpen(false)}>{taskPool}</FormDialog>}
    {selectedDay && <Suspense fallback={<FormDialog title={new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric", year: "numeric" }).format(new Date(selectedDay + "T12:00:00Z"))} closeLabel="Close day tasks" onClose={() => setSelectedDay(null)} className="sm:max-w-4xl"><ContentLoading label="Loading day tasks…" /></FormDialog>}><CalendarDayDialog date={selectedDay} onDate={setSelectedDay} tasks={tasks.filter(task => taskOnCalendarDate(task, selectedDay, dateMode))} holidays={holidays.holidays.filter(holiday => holiday.date === selectedDay)} onClose={() => setSelectedDay(null)} onEdit={onEdit} onUpdate={onReschedule} onNew={onNew} onReport={date => { setSelectedDay(null); onReport(date); }} /></Suspense>}
    {scheduling && <FormDialog title="Schedule task" closeLabel="Close scheduling" onClose={() => setScheduling(null)}>
      <p className="font-semibold wrap-anywhere">{scheduling.title}</p>
      <FormField label={dateMode === "deadline" ? "Deadline" : "Start date"}><Input type="date" aria-label="Schedule date" value={scheduleDate} onChange={event => setScheduleDate(event.target.value)} /></FormField>
      <FormDialogFooter><Button disabled={!scheduleDate} onClick={() => { try { setMove({ before: scheduling, after: calendarReschedule(scheduling, scheduleDate, dateMode, today), target: scheduleDate, mode: dateMode }); setScheduling(null); setMoveError(""); } catch { setMoveError("Choose a valid date."); } }}>Review schedule</Button></FormDialogFooter>
      {moveError && <p role="alert" className="text-sm text-destructive">{moveError}</p>}
    </FormDialog>}
    {moveError && !move && <p role="alert" className="text-sm text-destructive">{moveError}</p>}
    {move && <FormDialog title="Reschedule task" closeLabel="Close rescheduling" busy={saving || rescheduling} onClose={() => setMove(null)}>
      <p className="font-semibold wrap-anywhere">{move.before.title}</p>
      {!move.target ? <p className="text-sm">Return this task to To do and clear its schedule?</p> : <p className="text-sm">{move.mode === "deadline" ? "Deadline" : "Start"}: {move.mode === "deadline" ? move.before.dueDate || "Not set" : move.before.date || "Unscheduled"} → {move.mode === "deadline" ? (move.after.dueDate || "Not set") : (move.after.date || "Unscheduled")}</p>}
      {move.before.status !== move.after.status && <p className="text-sm">Status: {move.before.status} → {move.after.status}</p>}
      {move.mode !== "deadline" && move.after.endDate && <p className="text-sm">End: {move.after.endDate} {move.after.endTime}</p>}
      {moveError && <p role="alert" className="text-sm text-destructive">{saveError || moveError}</p>}
      <FormDialogFooter><Button pending={saving || rescheduling} pendingLabel="Rescheduling…" onClick={async () => { if(saving || rescheduling)return;setRescheduling(true);try{if (await onReschedule(move.after,move.before)) setMove(null); else setMoveError("Unable to reschedule. Reopen task details if the task has changed.");}finally{setRescheduling(false);} }}>Confirm reschedule</Button></FormDialogFooter>
    </FormDialog>}
  </div>;
}
