"use client";

import Link from "next/link";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { companyLanding, companyNavigation } from "@/lib/role-navigation.mjs";
import { redirect, usePathname, useRouter, useSearchParams } from "next/navigation";
import { WorkspaceDataProvider, useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { DailyReports } from "./daily-reports";
import { TaskHistory } from "./task-history";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "./ui/accordion";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { NativeSelect } from "./ui/native-select";
import { AccessStatus } from "./access-status";
import {
  WORKSPACE_ROUTES,
  type WorkspaceSection,
} from "@/lib/workspace-navigation";
import type { WorkspaceAccess } from "@/lib/workspace-access";
import { localId } from "@/lib/local-id";
import { taskDeadline, taskInMonth } from "@/lib/workspace-client";
import { TaskAssignmentShortcuts, TaskBoard, TaskCalendar, TaskFilters, TasksTable } from "./task-views";
import { TaskDaily } from "./task-daily";
import { ChecklistEditor } from "./task-checklist";
import { PageHeading } from "./page-heading";
import { WorkspaceShell } from "./workspace-shell";
import { TaskSummary, TaskOverviewPanels } from "./dashboard-overview";
import { Badge } from "./ui/badge";
import "@/app/company.css";
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  CalendarDays,
  Check,
  Clock3,
  FolderClosed,
  LayoutDashboard,
  Search,
  ListTodo,
  Plus,
  Users,
  X,
  FileChartColumn,
  Settings2,
  ShieldCheck,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import {
  STATUSES,
  type Status,
  type Task,
} from "@/lib/preview-tasks";

type Page = WorkspaceSection;
type View = "board" | "table" | "calendar" | "daily";
const navItems: { id: Page; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "tasks", label: "All tasks", icon: ListTodo },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "reports", label: "Daily report", icon: FileChartColumn },
  { id: "team", label: "Team", icon: Users },
  { id: "settings", label: "Preferences", icon: Settings2 },
  { id: "admin", label: "Administration", icon: ShieldCheck },
];
const companyIcons: Record<string, LucideIcon> = {overview:LayoutDashboard,projects:FolderClosed,tasks:ListTodo,team:Users,reports:FileChartColumn,settings:Settings2};
type WorkspaceProps = {
  today: string;
  initialPage?: Page;
  routed?: boolean;
  access?: WorkspaceAccess;
  children?: ReactNode;
};
export function WorkspaceHome(props: WorkspaceProps) {
  return (
    <WorkspaceDataProvider scope={props.routed ? "workspace" : "public"} remote={props.access?.mode === "authenticated"} initialSnapshot={props.access?.initialSnapshot}>
      <WorkspaceContent {...props} />
    </WorkspaceDataProvider>
  );
}
function WorkspaceContent({
  today,
  initialPage = "overview",
  routed = false,
  access,
  children,
}: WorkspaceProps) {
  const { directory, saveTasks, remote, role, userId, saving, refreshing, error: dataError, refresh } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const router = useRouter();
  const pathname = usePathname();
  const [navigating, startNavigation] = useTransition();
  const params = useSearchParams();
  const tasks = useWorkspaceTasks();
  const [previewPage, setPage] = useState<Page>(initialPage);
  const page = routed ? (Object.entries(WORKSPACE_ROUTES).find(([, route]) => pathname === route || pathname.startsWith(route + "/"))?.[0] as Page | undefined) ?? initialPage : previewPage;
  const [selectedView, setView] = useState<View>(
    initialPage === "calendar" || params.get("view") === "calendar" ? "calendar" : remote || initialPage === "tasks" ? "table" : "board",
  );
  const view = page === "calendar" || params.get("view") === "calendar" ? "calendar" : selectedView;
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [status, setStatus] = useState("all");
  const [deadline, setDeadline] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const selectedDate = params.get("date");
  const [reportDate, setReportDate] = useState(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) && new Date(selectedDate).toISOString().slice(0, 10) === selectedDate ? selectedDate : today);
  const [includeEarlier, setIncludeEarlier] = useState(true);
  const [dailyDate, setDailyDate] = useState(today);
  const [newDefaults, setNewDefaults] = useState<{date?: string; assignee?: string}>({});
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [newTaskStatus, setNewTaskStatus] = useState<Status>("To do");
  const [notice, setNotice] = useState("");
  const [completion, setCompletion] = useState<{ task: Task; resolve: (value: boolean) => void } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const roleNav = companyNavigation(role);
  const currentNav = roleNav.find(item => item.href === pathname);
  const pageTitle = remote ? currentNav?.label || (page === "settings" ? "Account preferences" : "Tasks") : navItems.find((item) => item.id === page)!.label;
  const isTaskPage = ["overview", "tasks", "calendar", "reports"].includes(
    page,
  );
  const visibleNav = navItems.filter((item) =>
    routed
      ? item.id !== "admin" || (remote ? role === "Admin" : access?.isAdmin)
      : ["overview", "tasks", "calendar", "reports"].includes(item.id),
  );
  const filtered = tasks.filter(
    (task) =>
      (page !== "tasks" || (view === "calendar" || view === "daily") || taskInMonth(task, month, today, includeEarlier)) &&
      (assignee === "all" || (assignee === "__mine" ? task.assignee === userId : assignee === "__unassigned" ? !task.assignee : task.assignee === assignee)) &&
      (status === "all" || task.status === status) &&
      (projectFilter === "all" || task.project === projectFilter) &&
      (deadline === "all" || taskDeadline(task, today) === deadline) &&
      `${task.title} ${task.description} ${task.project}`
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (searchRef.current?.getClientRects().length) searchRef.current.focus();
        else document.querySelector<HTMLInputElement>('[aria-label="Search task list"]')?.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function navigate(next: Page, date?: string) {
    if (routed) {
      startNavigation(() => router.push(WORKSPACE_ROUTES[next] + (date ? `?date=${encodeURIComponent(date)}${next === "reports" ? "&view=planned" : ""}` : "")));
      return;
    }
    setPage(next);
    if (next === "calendar") setView("calendar");
    if (next === "tasks" && view === "calendar") setView("table");
  }

  async function save(next: Task[]) {
    try {
      const completing = next.find(task => task.status === "Done" && tasks.find(old => old.id === task.id)?.status !== "Done" && task.subtasks?.some(item => !item.done));
      if (completing && !await new Promise<boolean>(resolve => setCompletion({ task: completing, resolve }))) return false;
      if (!await saveTasks(next)) return false;
      setNotice("");
      return true;
    } catch {
      setNotice(
        "Unable to save this task. Please try again.",
      );
      return false;
    }
  }

  function openNew(nextStatus: Status = "To do", defaults: { date?: string; assignee?: string } = {}) {
    if (!canManage || saving || !directory.projects.some(project => !project.archived)) return;
    setNewDefaults(defaults);
    setNewTaskStatus(nextStatus);
    setEditing(null);
  }

  function changeStatus(id: string, nextStatus: Status) {
    save(
      tasks.map((task) =>
        task.id === id ? { ...task, status: nextStatus } : task,
      ),
    );
  }

  async function updateTask(task: Task) {
    const current = tasks.find(item => item.id === task.id);
    if (!current || current.version !== task.version) { setNotice("This task changed. Reopen it before saving."); return false; }
    return save(tasks.map(item => item.id === task.id ? task : item));
  }

  function changeView(nextView: View) {
    setView(nextView);
    if (routed && params.has("view")) { const next = new URLSearchParams(params.toString()); next.delete("view"); router.replace(pathname + (next.size ? "?" + next.toString() : "")); }
  }
  function changeDeadline(next: string) {
    setDeadline(next);
    if (next !== "all" && page === "tasks") {
      setMonth(today.slice(0, 7) + "-01");
      if (view === "calendar") changeView("table");
    }
  }



  if (page === "admin" && routed && (remote ? role !== "Admin" : !access?.isAdmin)) {
    if (remote) redirect(companyLanding(role));
    return <AccessStatus state="restricted" email={access?.email} />;
  }

  const assignmentActions = remote ? <TaskAssignmentShortcuts assignee={assignee} onAssignee={setAssignee} /> : undefined;
  return (
    <WorkspaceShell access={access} navigation={remote ? roleNav.map(item => ({
      id: item.href, label: item.label, icon: companyIcons[item.icon], active: pathname === item.href, href: item.href,
      select: () => startNavigation(() => router.push(item.href)),
    })) : visibleNav.map(item => ({ id: item.id, label: item.label, icon: item.icon, active: page === item.id, href: routed ? WORKSPACE_ROUTES[item.id] : undefined, count: item.id === "tasks" ? tasks.length : undefined, select: () => navigate(item.id) }))}
      stickyHeader={page === "tasks" || page === "calendar"} navigating={navigating} showSearch={false} query={query} onQuery={setQuery} searchRef={searchRef}>
          <PageHeading sticky={page === "tasks" || page === "calendar"}>
            <div className={page === "tasks" ? "basis-full" : undefined}>
              <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight sm:text-3xl">
                {pageTitle}
                {!remote && <Badge variant="outline">Demo</Badge>}
              </h1>

            </div>
            <div className={page === "tasks" ? "flex w-full flex-wrap items-center gap-3" : "ml-auto min-w-0 flex-1"}>
          {remote && page === "tasks" && <div className="flex flex-wrap gap-2" aria-label="Task deadlines">
            {([{ id: "overdue", label: "Overdue" }, { id: "today", label: "Due today" }] as const).map(item => <Button key={item.id} variant={deadline === item.id ? "secondary" : "outline"} aria-pressed={deadline === item.id} onClick={() => {
              changeDeadline(deadline === item.id ? "all" : item.id); setQuery(""); setAssignee("all"); setStatus("all"); setProjectFilter("all");
            }}><Clock3 aria-hidden="true" />{item.label}: {tasks.filter(task => taskDeadline(task, today) === item.id).length}</Button>)}
          </div>}
            <div className="ml-auto flex min-w-0 flex-1 basis-full items-center justify-end gap-2 sm:basis-auto">
            {isTaskPage && page !== "reports" && <div className="relative min-w-0 max-w-64 flex-1 sm:mr-2">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
              <Input ref={searchRef} aria-label="Search tasks" placeholder="Search tasks…" className="pl-9" value={query} onChange={event => setQuery(event.target.value)} />
            </div>}
            {remote && <>
              <span className="sr-only" role="status">{saving ? "Saving…" : refreshing ? "Refreshing…" : ""}</span>
              <Button variant="outline" size="icon" aria-label="Refresh data" title="Refresh data" disabled={saving || refreshing} onClick={() => void refresh()}><RefreshCw className={refreshing ? "motion-safe:animate-spin" : ""} aria-hidden="true" /></Button>
            </>}
            {isTaskPage && canManage && (
              <Button onClick={() => openNew("To do", view === "daily" ? { date: dailyDate } : {})} disabled={saving || !directory.projects.some(project => !project.archived)} title={!directory.projects.some(project => !project.archived) ? "Create a project in Projects first" : undefined}>
                <Plus size={18} />
                New task
              </Button>
            )}
            </div>
            </div>
          </PageHeading>
          {remote && page === "tasks" && <>
            {canManage && !directory.projects.some(project => !project.archived) ? <section aria-label="Task setup" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground sm:p-5">
              <div className="min-w-0 space-y-1"><h2 className="font-semibold">Start with an active project</h2><p className="leading-relaxed text-muted-foreground">Create a project, or restore an archived one, before adding tasks.</p></div>
              <Button variant="outline" asChild><Link href="/admin/projects">Open Projects</Link></Button>
            </section> : !canManage && !tasks.length && <section aria-label="Getting started with tasks" className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground sm:p-5">
              <h2 className="font-semibold">No tasks assigned yet</h2>
              <p className="leading-relaxed text-muted-foreground">Your Company Admin assigns tasks to you. Use Refresh data to check for new assignments, or contact your administrator.</p>
            </section>}
          </>}
          {dataError && <div role="alert" className="rounded-lg border border-destructive/30 bg-card p-4 text-sm text-destructive">{dataError}</div>}
          {notice && (
            <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-4 text-sm text-destructive">
              <span className="min-w-0 wrap-anywhere">{notice}</span>
              <Button variant="ghost" size="icon"
                aria-label="Dismiss message"
                title="Dismiss message"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </Button>
            </div>
          )}

          {page === "overview" && <TaskSummary today={today} />}

          {children}

          {isTaskPage && (page === "reports" ? <section className="min-w-0 rounded-xl border border-border bg-card text-card-foreground" aria-label="Daily task report">
            <DailyReports key={params.toString()} initialDate={reportDate} routed={routed} onDateChange={setReportDate} onOpenTask={setEditing} />
          </section> : <section className="min-w-0 rounded-xl border border-border bg-card text-sm text-card-foreground" aria-label="Task workspace">
            <TaskFilters assignmentActions={assignmentActions} sticky={page === "tasks" || page === "calendar"} heading={page === "overview" ? "Team tasks" : undefined} count={filtered.length} view={view} calendarOnly={page === "calendar"} onView={changeView} month={page === "tasks" && (view === "table" || view === "board") ? month : undefined} includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} today={today} onMonth={next => { setMonth(next); setDeadline("all"); }} archiveAccess={page === "tasks"} query={query} onQuery={setQuery} project={projectFilter} onProject={setProjectFilter} assignee={assignee} onAssignee={setAssignee} status={status} onStatus={setStatus} deadline={deadline} onDeadline={changeDeadline} onClear={() => { setQuery(""); setAssignee("all"); setStatus("all"); setDeadline("all"); setProjectFilter("all"); }} />
            {page === "calendar" || view === "calendar" ? <TaskCalendar includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} assignmentActions={assignmentActions} tasks={filtered} today={today} month={month} onMonth={setMonth} onEdit={setEditing} onReschedule={updateTask} onNew={date => openNew("To do", { date })} onReport={date => { setReportDate(date); navigate("reports", date); }} />
              : view === "daily" ? <TaskDaily assignmentActions={assignmentActions} tasks={filtered} today={today} date={dailyDate} onDate={setDailyDate} onEdit={setEditing} onUpdate={updateTask} onNew={(date, assignee) => openNew("To do", { date, assignee })} />
              : view === "table" ? <TasksTable tasks={filtered} today={today} onEdit={setEditing} onUpdate={updateTask} />
              : <TaskBoard tasks={filtered} today={today} onEdit={setEditing} onNew={openNew} onStatus={changeStatus} onUpdate={updateTask} />}
          </section>)}

          {page === "overview" && <TaskOverviewPanels today={today} onCalendar={() => navigate("calendar")} onEdit={setEditing} />}
          {!remote && <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-5 text-xs text-muted-foreground"><span>Demo data stays in this browser.</span><span>COLICONSTRUCT · TASK MANAGER</span></footer>}
      {editing !== undefined && (
        <TaskDialog
          task={editing}
          initialAssignee={newDefaults.assignee}
          initialDate={newDefaults.date ?? (page === "reports" ? selectedDate && Number.isFinite(Date.parse(selectedDate)) ? selectedDate : reportDate : (page === "tasks" || page === "calendar") && month.slice(0, 7) !== today.slice(0, 7) ? month : today)}
          initialStatus={newTaskStatus}
          onClose={() => setEditing(undefined)}
          onSave={async (task) => {
            if (
              await save(
                editing
                  ? tasks.map((item) => (item.id === task.id ? task : item))
                  : [...tasks, task],
              )
            )
              setEditing(undefined);
          }}
        />
      )}
      {completion && <FormDialog title="Complete task?" closeLabel="Close completion confirmation" onClose={() => { completion.resolve(false); setCompletion(null); }}>
        <p className="text-sm">{completion.task.subtasks!.filter(item => !item.done).length} subtasks remain unchecked in <strong>{completion.task.title}</strong>. Mark the task Done anyway?</p>
        <FormDialogFooter>
          <Button variant="outline" onClick={() => { completion.resolve(false); setCompletion(null); }}>Keep working</Button>
          <Button onClick={() => { completion.resolve(true); setCompletion(null); }}>Mark task Done</Button>
        </FormDialogFooter>
      </FormDialog>}
    </WorkspaceShell>
  );
}

function TaskDialog({
  task,
  initialDate,
  initialStatus,
  initialAssignee,
  onClose,
  onSave,
}: {
  task: Task | null;
  initialDate: string;
  initialStatus: Status;
  initialAssignee?: string;
  onClose: () => void;
  onSave: (task: Task) => Promise<void>;
}) {
  const { directory, remote, role, saving, error, conflict, refresh, setTaskArchived } = useWorkspaceData();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [subtasks, setSubtasks] = useState(task?.subtasks ?? []);
  const progressOnly = remote && role === "Member";
  const members = directory.members.filter(
    (member) => member.active || member.id === task?.assignee,
  );
  const projects = directory.projects.filter(
    (project) => !project.archived || (remote ? project.id === task?.projectId : project.name === task?.project),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (progressOnly && task) {
      await onSave({ ...task, subtasks, status: form.get("status") as Status });
      return;
    }
    const blank = subtasks.findIndex(item => !item.title.trim());
    if (blank >= 0) {
      reportFieldError(event.currentTarget.querySelector<HTMLInputElement>(`[data-subtask-id="${subtasks[blank].id}"]`)!, "Enter a subtask title, or remove the empty item.");
      return;
    }
    const title = String(form.get("title") ?? "").trim();
    if (!title) {
      reportFieldError(namedField(event.currentTarget,"title"),"Enter a task title.");
      return;
    }
    const projectValue = String(form.get("project"));
    await onSave({
      ...task,
      id: task?.id ?? localId(),
      title,
      description: String(form.get("description") ?? "").trim(),
      subtasks: subtasks.map(item => ({ ...item, title: item.title.trim() })),
      status: form.get("status") as Status,
      priority: form.get("priority") as Task["priority"],
      assignee: String(form.get("assignee")),
      project: remote ? directory.projects.find(project => project.id === projectValue)?.name ?? "Project" : projectValue,
      projectId: remote ? projectValue : undefined,
      date: String(form.get("date")),
      time: String(form.get("time")),
      ...(remote ? { dueDate: String(form.get("dueDate") || ""), endTime: String(form.get("endTime") || ""), endDate: String(form.get("endDate") || form.get("date") || "") } : {}),
    });
  }
  const statusField = <FormField label="Status"><NativeSelect name="status" disabled={saving} autoFocus={progressOnly} defaultValue={task?.status ?? initialStatus}>
    {STATUSES.map(item => <option key={item}>{item}</option>)}
  </NativeSelect></FormField>;
  const taskFields = <>
        <FormField label="Task name"><Input
            name="title"
            readOnly={progressOnly}
            required
            maxLength={150}
            defaultValue={task?.title ?? ""}
            placeholder="What needs to get done?"
            autoFocus={!progressOnly}
          />
        </FormField>
        <FormField label="Description"><Textarea
            name="description"
            readOnly={progressOnly}
            className="min-h-24 resize-y"
            rows={3}
            maxLength={2000}
            defaultValue={task?.description ?? ""}
            placeholder="Add a little context for your team…"
          />
        </FormField>
        <div className="grid gap-4 min-[380px]:grid-cols-2">
          <FormField label="Assignee"><NativeSelect
              name="assignee"
              disabled={progressOnly}
              defaultValue={task?.assignee ?? initialAssignee ?? members[0]?.id ?? ""}
            >
              {remote && <option value="">Unassigned</option>}
              {members.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Project"><NativeSelect
              name="project"
              disabled={progressOnly}
              required
              defaultValue={remote ? task?.projectId ?? projects[0]?.id ?? "" : task?.project ?? projects[0]?.name ?? ""}
            >
              {projects.map((project) => (
                <option key={project.id} value={remote ? project.id : project.name}>
                  {project.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <div className="grid gap-4 min-[380px]:grid-cols-2">
          {!progressOnly && statusField}
          <FormField label="Priority"><NativeSelect name="priority" disabled={progressOnly} defaultValue={task?.priority ?? "Medium"}>
              {["High", "Medium", "Low"].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        <div className="grid gap-4 min-[380px]:grid-cols-2">
          <FormField label="Scheduled date"><Input
              name="date"
              data-required-with={remote ? "time,endTime" : undefined}
              data-required-message="Choose a scheduled date for the task times."
              disabled={progressOnly}
              type="date"
              required={!remote}
              defaultValue={task?.date ?? initialDate}
            />
          </FormField>
          <FormField label="Time"><Input
              name="time"
              data-required-with={remote ? "endTime" : undefined}
              data-required-message="Choose a start time."
              disabled={progressOnly}
              type="time"
              defaultValue={task?.time ?? (remote ? "" : "09:00")}
            />
          </FormField>
        </div>
        {remote && <>
          <p className="text-xs leading-relaxed text-muted-foreground">All day if blank · {directory.settings.timezone}</p>
          <div className="grid gap-4 min-[380px]:grid-cols-2">
            <FormField label="End time"><Input name="endTime" type="time" data-required-with="time" data-required-message="Choose an end time." disabled={progressOnly} defaultValue={task?.endTime ?? ""} /></FormField>
            <FormField label="End date (if different)"><Input name="endDate" type="date" disabled={progressOnly} defaultValue={task?.endDate && task.endDate !== task.date ? task.endDate : ""} /></FormField>
          </div>
          <FormField label="Due date"><Input name="dueDate" type="date" disabled={progressOnly} defaultValue={task?.dueDate ?? ""} /></FormField>
        </>}
  </>;
  return (
    <FormDialog title={task ? "Task details" : "Create a task"} closeLabel="Close task editor" busy={saving} onClose={onClose} className="sm:max-w-xl">
      <form onSubmit={submit} className="space-y-5">
        {progressOnly && <div className="space-y-4 rounded-lg border border-border bg-muted/50 p-4">
          <p className="font-medium wrap-anywhere">{task?.title}</p>
          {statusField}
        </div>}
        {progressOnly ? <Accordion type="single" collapsible className="rounded-lg border border-border px-4">
          <AccordionItem value="details"><AccordionTrigger>View task details and schedule</AccordionTrigger><AccordionContent className="space-y-5">{taskFields}</AccordionContent></AccordionItem>
        </Accordion> : taskFields}
        {(!progressOnly || subtasks.length > 0) && <ChecklistEditor items={subtasks} onChange={setSubtasks} progressOnly={progressOnly} disabled={saving} />}
        {remote && task && <TaskHistory taskId={task.id} version={task.version} />}
        {remote && task && !progressOnly && <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
          {confirmArchive ? <>
            <p>Archive this task? It leaves active views; history is kept. Restore it from Filters → Archived tasks.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="destructive" disabled={saving} onClick={async () => { if (await setTaskArchived(task.id, task.version!, true)) onClose(); }}>Confirm archive</Button>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmArchive(false)}>Keep task</Button>
            </div>
          </> : <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmArchive(true)}>Archive task</Button>}
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {conflict && <Button type="button" variant="outline" disabled={saving} onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</Button>}
        <FormDialogFooter>

          <Button type="submit" disabled={saving} aria-busy={saving}>
            <Check size={16} />
            {progressOnly ? "Save progress" : task ? "Save changes" : "Create task"}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
