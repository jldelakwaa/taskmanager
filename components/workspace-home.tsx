"use client";
import {ContactRound,CalendarClock} from "lucide-react";
import {useSchedule} from "./use-schedule";
import {workspaceRequest,workspaceToday} from "@/lib/workspace-client";
import {resolveProjectDispatch} from "@/lib/dispatch";
import {DispatchReadOnly,DispatchFields,RepeatSettings} from "./dispatch-fields";

import { checklistStatus } from "@/lib/task-checklist-status.mjs";
import type { ProgressChange } from "@/lib/task-progress-queue";
import { projectWbsNumbers, nextProjectWbs } from "@/lib/project-order.mjs";
import { TaskActionsProvider, type NewTaskDefaults } from "./task-actions";
import { useUrlQuery, replaceUrlQuery } from "./use-url-query";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { companyLanding, companyNavigation } from "@/lib/role-navigation.mjs";
import { redirect, usePathname, useRouter } from "next/navigation";
import { WorkspaceDataProvider, useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { DailyReports } from "./daily-reports";
import { TaskHistoryDialog } from "./task-history";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "./ui/accordion";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { TimePicker } from "./ui/time-picker";
import dynamic from "next/dynamic";
import { TaskColorPicker } from "./ui/task-color-picker";
import { RichTextView } from "./rich-text-view";
import { DateRangePicker } from "./ui/date-range-picker";
import { RichTextLoading } from "./rich-text-loading";
import { SearchPicker } from "./ui/search-picker";
import { PrioritySelect } from "./ui/priority-select";
import { NativeSelect } from "./ui/native-select";
import { AccessStatus } from "./access-status";
import {
  WORKSPACE_ROUTES,
  type WorkspaceSection,
} from "@/lib/workspace-navigation";
import type { WorkspaceAccess } from "@/lib/workspace-access";
import { localId } from "@/lib/local-id";
import { taskDeadline, taskInMonth } from "@/lib/workspace-client";
import { TaskAssignmentShortcuts, TaskCalendar, TaskFilters } from "./task-views";
import { TaskMonth } from "./task-month";
import { TaskDaily } from "./task-daily";
import { ChecklistEditor } from "./task-checklist";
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
  FolderClosed,
  Info,
  History,
  UserRound,
  LayoutDashboard,
  ListTodo,
  Users,
  X,
  FileChartColumn,
  Settings2,
  ShieldCheck,
  RefreshCw,
  Copy,
  type LucideIcon,
} from "lucide-react";
import {
  STATUSES,
  type Status,
  type Task,
} from "@/lib/preview-tasks";

type Page = WorkspaceSection;
type View = "table" | "calendar" | "daily";
const navItems: { id: Page; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "tasks", label: "All tasks", icon: ListTodo },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "reports", label: "Daily report", icon: FileChartColumn },
  { id: "team", label: "Team", icon: Users },
  { id: "settings", label: "Preferences", icon: Settings2 },
  { id: "admin", label: "Administration", icon: ShieldCheck },
];
const companyIcons: Record<string, LucideIcon> = {clients:ContactRound,availability:CalendarClock,overview:LayoutDashboard,projects:FolderClosed,tasks:ListTodo,team:Users,reports:FileChartColumn,settings:Settings2};
const RichTextEditor = dynamic(() => import("./rich-text-editor").then(module => module.RichTextEditor), {
  loading: () => <RichTextLoading />,
});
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
  const { directory, saveTasks, remote, role, userId, saving, refreshing, error: dataError,enqueueProgress,progressErrors,retryProgress,discardProgress, refresh, ensureMonth, loadTask, loadingTasks } = useWorkspaceData();
  const router = useRouter();
  const pathname = usePathname();
  const [navigating, startNavigation] = useTransition();
  const params = useUrlQuery();
  const tasks = useWorkspaceTasks();
  const [previewPage, setPage] = useState<Page>(initialPage);
  const page = routed ? (Object.entries(WORKSPACE_ROUTES).find(([, route]) => pathname === route || pathname.startsWith(route + "/"))?.[0] as Page | undefined) ?? initialPage : previewPage;
  const defaultView = page === "overview" ? "table" : "calendar";
  const [selectedView, setView] = useState<{ path: string; view: View }>({ path: pathname, view: defaultView });
  const requestedView = params.get("view");
  const view: View = page === "calendar" ? "calendar" : ["table", "daily", "calendar"].includes(requestedView || "") ? requestedView as View : selectedView.path === pathname ? selectedView.view : defaultView;
  const [localQuery, setQuery] = useState(params.get("q") || "");
  const [localAssignee, setAssignee] = useState(params.get("user") || "all");
  const [localStatus, setStatus] = useState(params.get("status") || "all");
  const [localDeadline, setDeadline] = useState(params.get("deadline") || "all");
  const [localProject, setProjectFilter] = useState(params.get("project") || "all");
  const selectedDate = params.get("date");
  const [reportDate, setReportDate] = useState(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) && new Date(selectedDate).toISOString().slice(0, 10) === selectedDate ? selectedDate : today);
  const [includeEarlier, setIncludeEarlier] = useState(true);
  const [localDailyDate, setDailyDate] = useState(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) ? selectedDate : today);
  const [newDefaults, setNewDefaults] = useState<NewTaskDefaults>({});
  const [localMonth, setMonth] = useState(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") || "") ? params.get("month") + "-01" : today.slice(0, 7) + "-01");
  const [duplicateFrom, setDuplicateFrom] = useState<Task | undefined>();
  const openedTask = useRef<string | null>(null);
  const routedTasks=routed && page === "tasks";
  const query=routedTasks ? params.get("q") || "" : localQuery;
  const assignee=routedTasks ? params.get("user") || "all" : localAssignee;
  const status=routedTasks ? params.get("status") || "all" : localStatus;
  const deadline=routedTasks ? params.get("deadline") || "all" : localDeadline;
  const projectFilter=routedTasks ? params.get("project") || "all" : localProject;
  const month=routedTasks ? /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") || "") ? params.get("month") + "-01" : today.slice(0,7)+"-01" : localMonth;
  const dailyDate=routedTasks && selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) ? selectedDate : localDailyDate;
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const focusTableSearch = useRef(false);
  const roleNav = companyNavigation(role);
  const navPath=pathname.startsWith("/admin/projects/") ? "/admin/projects" : pathname;
  const currentNav = roleNav.find(item => item.href === navPath);
  const pageTitle = remote ? currentNav?.label || (page === "settings" ? "Account preferences" : "Tasks") : navItems.find((item) => item.id === page)!.label;
  const isTaskPage = ["overview", "tasks", "calendar", "reports"].includes(
    page,
  );
  const visibleNav = navItems.filter(item => item.id !== "settings").filter((item) =>
    routed
      ? item.id !== "admin" || (remote ? role === "Admin" : access?.isAdmin)
      : ["overview", "tasks", "calendar", "reports"].includes(item.id),
  );
  const showFilters = view === "table";
  const filtered = tasks.filter(
    (task) =>
      (page !== "tasks" || (view === "calendar" || view === "daily") || taskInMonth(task, month, today, includeEarlier)) &&
      (assignee === "all" || (assignee === "__mine" ? task.assignee === userId : assignee === "__unassigned" ? !task.assignee : task.assignee === assignee)) &&
      (!showFilters || status === "all" || task.status === status) &&
      ((!showFilters && view !== "calendar" && page !== "calendar") || projectFilter === "all" || (task.projectId === projectFilter || task.project === projectFilter)) &&
      (!showFilters || deadline === "all" || taskDeadline(task, today) === deadline) &&
      (!showFilters || `${task.title} ${task.description} ${task.project}`
        .toLowerCase()
        .includes(query.toLowerCase().trim())),
  );
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !document.querySelector('[role="dialog"]')) {
        if (searchRef.current?.getClientRects().length) { event.preventDefault(); searchRef.current.focus(); }
        else {
          const table = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Task view"] button')).find(button => button.textContent?.trim() === "Table");
          if (table) { event.preventDefault(); focusTableSearch.current = true; table.click(); }
        }
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (view === "table" && focusTableSearch.current && searchRef.current) {
      searchRef.current.focus(); focusTableSearch.current = false;
    }
  }, [view]);

  function navigate(next: Page, date?: string) {
    if (routed) {
      startNavigation(() => router.push(WORKSPACE_ROUTES[next] + (date ? `?date=${encodeURIComponent(date)}${next === "reports" ? "&view=planned" : ""}` : "")));
      return;
    }
    setPage(next);
    if (next === "calendar" || next === "tasks") setView({ path: pathname, view: "calendar" });
  }

  async function save(next: Task[], baseTask?:Task) {
    try {
      const normalized=next.map(task=>JSON.stringify(task)===JSON.stringify(tasks.find(old=>old.id===task.id)) ? task : {...task,status:checklistStatus(task.status,task.subtasks)});
      if (!await saveTasks(normalized,baseTask)) return false;
      setNotice("");
      return true;
    } catch {
      setNotice(
        "Unable to save this task. Please try again.",
      );
      return false;
    }
  }

  function openNew(defaults: NewTaskDefaults = {}) {
    if (saving) return;
    setDuplicateFrom(undefined);setNewDefaults(defaults);
    setEditing(null);
  }


  async function updateProgress(task:Task,change:ProgressChange) {
    const current=tasks.find(item=>item.id===task.id);if(!current || saving)return;
    if("status" in change && current.subtasks?.length)return;
    enqueueProgress(task.id,change);
  }
  async function updateTask(task: Task, baseTask?:Task) {
    const current=baseTask || tasks.find(item=>item.id===task.id);
    if(!current)return false;
    return save(tasks.map(item=>item.id===task.id ? task : item),current);
  }

  function updateUrl(values: Record<string,string | null>) {
    if (!routed || page !== "tasks") return;
    const next = new URLSearchParams(window.location.search);
    for (const [key,value] of Object.entries(values)) if (!value || value === "all") next.delete(key);else next.set(key,value);
    replaceUrlQuery(pathname,next);
  }
  function changeMonth(value: string) { setMonth(value);setDeadline("all");updateUrl({month:value.slice(0,7),deadline:null}); }
  function openTask(task: Task) { openedTask.current=task.id;setEditing(task);updateUrl({task:task.id}); }
  function closeTask() { setEditing(undefined);openedTask.current=null;updateUrl({task:null}); }
  function duplicateTask(task: Task) { if (saving) return;setDuplicateFrom(task);setNewDefaults({date: today});setEditing(null);updateUrl({task:null}); }
  function changeView(nextView: View) {
    if (nextView === view) return;
    setView({ path: pathname, view: nextView });
    if (showFilters && nextView === "table") {
      updateUrl({ view: nextView });
      return;
    }
    // Only carry filters that remain visible in the destination view.
    const project = nextView === "daily" ? "all" : projectFilter;
    setQuery("");
    setProjectFilter(project);
    setAssignee("all");
    setStatus("all");
    setDeadline("all");
    updateUrl({ view: nextView, project, user: null, status: null, deadline: null, q: null });
  }
  const requestedTask=params.get("task");
  useEffect(() => { if (requestedTask && requestedTask !== openedTask.current) { let active=true;openedTask.current=requestedTask;void loadTask(requestedTask).then(task => { if(active && task) setEditing(task); });return () => {active=false;}; } },[requestedTask,loadTask]);
  const visibleMonth = (page === "reports" ? reportDate : view === "daily" ? dailyDate : month).slice(0,7);
  useEffect(() => { if (page === "tasks" || page === "calendar" || page === "reports" || page === "overview") void ensureMonth(visibleMonth); },[page,visibleMonth,ensureMonth]);
  function changeDeadline(next: string) {
    setDeadline(next);
    if (next !== "all" && page === "tasks") {
      setMonth(today.slice(0, 7) + "-01");updateUrl({month:today.slice(0,7),deadline:next});
      if (view === "calendar") changeView("table");
    }
  }



  if (page === "admin" && routed && (remote ? role !== "Admin" : !access?.isAdmin)) {
    if (remote) redirect(companyLanding(role));
    return <AccessStatus state="restricted" email={access?.email} />;
  }

  const calendarMode = isTaskPage && page !== "reports" && (page === "calendar" || view === "calendar");
  const refreshAction = remote && <Button variant="ghost" size="icon" aria-label="Refresh data" title="Refresh data" disabled={saving || refreshing} onClick={() => void refresh()}><RefreshCw className={refreshing ? "motion-safe:animate-spin" : ""} aria-hidden="true" /></Button>;
  const calendarAssignmentActions=<TaskAssignmentShortcuts assignee={assignee} onAssignee={value=>{setAssignee(value);updateUrl({user:value});}} projectPicker={<div className="w-40"><SearchPicker name="calendarProject" title="Filter by project" searchLabel="Search projects" closeLabel="Close project filter" aria-label="Filter calendar by project" noneLabel="All projects" emptyMessage="No projects found." variant="outline" value={projectFilter === "all" ? "" : projectFilter} onValueChange={value=>{setProjectFilter(value || "all");updateUrl({project:value || null});}} options={directory.projects.filter(project=>!project.archived).map(project=>({value:remote ? project.id : project.name,label:project.name}))} /></div>} />;
  const assignmentActions = remote ? <TaskAssignmentShortcuts assignee={assignee} onAssignee={value => {setAssignee(value);updateUrl({user:value});}} /> : undefined;
  return (
    <TaskActionsProvider progress={updateProgress} create={openNew} open={openTask} update={updateTask}><WorkspaceShell title={pageTitle} badge={!remote ? <Badge variant="outline" className="hidden border-current/30 bg-shell-header-foreground/10 text-inherit sm:inline-flex">Demo</Badge> : undefined} access={access} navigation={remote ? roleNav.filter(item => item.icon !== "settings").map(item => ({
      id: item.href, label: item.label, icon: companyIcons[item.icon], active: navPath === item.href, href: item.href,
      select: () => { if (item.href === "/tasks") setView({ path: item.href, view: "calendar" }); startNavigation(() => router.push(item.href)); },
    })) : visibleNav.map(item => ({ id: item.id, label: item.label, icon: item.icon, active: page === item.id, href: routed ? WORKSPACE_ROUTES[item.id] : undefined, count: item.id === "tasks" ? tasks.length : undefined, select: () => navigate(item.id) }))}
      headerActions={!isTaskPage ? refreshAction : undefined} taskMode={isTaskPage && page !== "reports"} calendarMode={calendarMode} navigating={navigating} showSearch={false} query={query} onQuery={setQuery} searchRef={searchRef}>
          {progressErrors.map(error=><div key={error.id} role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-card p-3 text-sm"><span className="min-w-0 flex-1 text-destructive wrap-anywhere">Could not save checkbox changes for {error.title}. {error.message}</span><Button variant="outline" onClick={()=>void retryProgress(error.id)}>Retry</Button><Button variant="ghost" onClick={()=>discardProgress(error.id)}>Discard</Button></div>)}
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

          {page === "overview" && !calendarMode && <TaskSummary today={today} />}

          {children}

          {isTaskPage && (page === "reports" ? <section className="min-w-0 rounded-xl border border-border bg-card text-card-foreground" aria-label="Daily task report">
            <DailyReports initialDate={reportDate} routed={routed} onDateChange={setReportDate} onOpenTask={setEditing} />
          </section> : <section className={calendarMode ? "flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card text-sm text-card-foreground" : "min-w-0 rounded-xl border border-border bg-card text-sm text-card-foreground"} aria-label="Task workspace" aria-busy={loadingTasks}>
            <TaskFilters refreshAction={refreshAction} searchRef={searchRef} actions={<><span className="sr-only" role="status">{saving ? "Saving…" : refreshing ? "Refreshing…" : ""}</span><CreateButton item="Task" onClick={() => openNew()} disabled={saving} /></>} assignmentActions={assignmentActions} sticky={!calendarMode && (page === "tasks" || page === "calendar")} heading={page === "overview" ? "Team tasks" : undefined} count={filtered.length} view={view} calendarOnly={page === "calendar"} onView={changeView} month={page === "tasks" && view === "table" ? month : undefined} includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} today={today} onMonth={changeMonth} query={query} onQuery={value => {setQuery(value);updateUrl({q:value});}} project={projectFilter} onProject={value => {setProjectFilter(value);updateUrl({project:value});}} assignee={assignee} onAssignee={value => {setAssignee(value);updateUrl({user:value});}} status={status} onStatus={value => {setStatus(value);updateUrl({status:value});}} deadline={deadline} onDeadline={value => {changeDeadline(value);updateUrl({deadline:value});}} onClear={() => { setQuery(""); setAssignee("all"); setStatus("all"); setDeadline("all"); setProjectFilter("all");updateUrl({q:null,user:null,status:null,deadline:null,project:null}); }} />
            {loadingTasks && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Loading tasks…</p>}
            {page === "calendar" || view === "calendar" ? <TaskCalendar includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} assignmentActions={calendarAssignmentActions} tasks={filtered} today={today} month={month} onMonth={changeMonth} onEdit={openTask} onReschedule={updateTask} onNew={(date, endDate, time, endTime) => openNew({ date, endDate, time, endTime })} onReport={date => { setReportDate(date); navigate("reports", date); }} />
              : view === "daily" ? <TaskDaily assignmentActions={assignmentActions} tasks={filtered} today={today} date={dailyDate} onDate={value => {setDailyDate(value);updateUrl({date:value});}} onEdit={openTask} onUpdate={updateTask} onNew={(date, assignee) => openNew({ date, assignee })} />
              : <TaskMonth tasks={filtered} today={today} assignmentActions={page !== "tasks" ? assignmentActions : undefined} onEdit={openTask} onUpdate={updateTask} />}
          </section>)}

          {page === "overview" && !calendarMode && <TaskOverviewPanels today={today} onCalendar={() => navigate("calendar")} onEdit={openTask} />}
          {!remote && !calendarMode && <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-5 text-xs text-muted-foreground"><span>Demo data stays in this browser.</span><span>COLICONSTRUCT · TASK MANAGER</span></footer>}
      {editing !== undefined && (!editing || !remote || role === "Admin" || tasks.some(task => task.id === editing.id && task.assignee === userId)) && (
        <TaskDialog
          key={editing?.id || "new-task"}
          task={editing}
          template={duplicateFrom}
          onDuplicate={duplicateTask}
          initialAssignee={newDefaults.assignee ?? (assignee === "__mine" ? userId || undefined : !["all","__unassigned"].includes(assignee) ? assignee : undefined)}
          initialProject={newDefaults.project ?? (projectFilter !== "all" ? projectFilter : undefined)}
          initialEndDate={newDefaults.endDate}
          initialTime={newDefaults.time}
          initialEndTime={newDefaults.endTime}
          initialDate={newDefaults.date ?? (page === "reports" ? selectedDate && Number.isFinite(Date.parse(selectedDate)) ? selectedDate : reportDate : (page === "tasks" || page === "calendar") && month.slice(0, 7) !== today.slice(0, 7) ? month : today)}
          onClose={closeTask}
          onSave={async (task) => {
            if (
              await save(
                editing
                  ? tasks.map((item) => (item.id === task.id ? task : item))
                  : [...tasks, task],
                editing || undefined,
              )
            ){closeTask();}
          }}
        />
      )}
    </WorkspaceShell></TaskActionsProvider>
  );
}

function TaskDialog({
  task,
  template,
  onDuplicate,
  initialDate,
  initialEndDate: initialFinish,
  initialTime,
  initialEndTime,
  initialAssignee,
  initialProject,
  onClose,
  onSave,
}: {
  task: Task | null;
  template?: Task;
  onDuplicate: (task: Task) => void;
  initialDate: string;
  initialEndDate?: string;
  initialTime?: string;
  initialEndTime?: string;
  initialAssignee?: string;
  initialProject?: string;
  onClose: () => void;
  onSave: (task: Task) => Promise<void>;
}) {
  const { directory, tasks, remote, role, userId, saving:workspaceSaving, error, conflict, refresh, projectLoaded, progressErrors,retryProgress,discardProgress } = useWorkspaceData();
  const [submitting,setSubmitting]=useState(false);
  const saving=workspaceSaving || submitting;
  const progressError=progressErrors.find(item=>item.id===task?.id);
  const source=task || template;
  const [taskId]=useState(()=>task?.id || localId());
  const dirty=useRef(false);
  const [description, setDescription] = useState(source?.description || "");
  const [descriptionDoc, setDescriptionDoc] = useState(source?.descriptionDoc || null);
  const [color, setColor] = useState<NonNullable<Task["color"]>>(source?.color || "blue");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [subtasks, setSubtasks] = useState(task?.subtasks ?? template?.subtasks?.map(item => ({...item,id:localId(),done:false})) ?? []);
  const progressOnly = remote && role === "Member" && !!task;
  const canAssign = !remote || role === "Admin";
  const initialEndDate = task?.endDate || task?.dueDate || "";
  const [startDate, setStartDate] = useState(task?.date ?? initialDate);
  const [endDate, setEndDate] = useState(task ? initialEndDate : initialFinish || initialDate);
  const [dispatchForm,setDispatch]=useState(source?.dispatch);
  const schedule=useSchedule(remote && canAssign && dispatchForm ? startDate || workspaceToday(directory.settings.timezone) : "");
  const [chosenProject,setChosenProject]=useState(remote ? source ? source.projectId || "" : initialProject || "" : source ? source.project === "No project" ? "" : source.project : initialProject || "");
  const planningProject=directory.projects.find(project=>remote ? project.id===chosenProject : project.name===chosenProject);
  const dispatch=source?.dispatch===dispatchForm ? dispatchForm : resolveProjectDispatch(dispatchForm,schedule.data?.resources,planningProject?.clientId);
  const [series,setSeries]=useState<{id:string;version:number;day:string|null}[]>();
  const [checkingSeries,setCheckingSeries]=useState(false);
  const [seriesError,setSeriesError]=useState("");
  async function checkSeries(){
    if(!task || checkingSeries)return;
    setCheckingSeries(true);setSeriesError("");
    try{
      const rows=await workspaceRequest<{id:string;version:number;day:string|null}[]>("/tasks/"+task.id+"?series=following");
      if(rows.length<2)setSeriesError("No later unfinished tasks in this series.");
      else setSeries(rows);
    }catch(cause){setSeriesError(cause instanceof Error ? cause.message : "Could not load this series.");}
    finally{setCheckingSeries(false);}
  }
  const [repeat,setRepeat]=useState<Task["repeat"]>();
  const [clock,setClock]=useState(task?.time ?? initialTime ?? "");
  const [finishClock,setFinishClock]=useState(task?.endTime ?? initialEndTime ?? "");
  const timesRequired = !progressOnly && Boolean(dispatch || clock || finishClock);
  const datesRequired = !progressOnly && (timesRequired || !!repeat);
  const timeHint = `${dispatch ? "Clock-in to return" : "All day if blank"} · ${directory.settings.timezone || "Asia/Manila"}`;

  const members = directory.members.filter(
    (member) => member.active || member.id === task?.assignee,
  );
  const sameProject = task && chosenProject === (remote ? task.projectId : task.project);
  const projectRows = chosenProject && (!remote || projectLoaded(chosenProject))
    ? tasks.filter(item=>remote ? item.projectId===chosenProject : item.project===chosenProject) : null;
  const wbs = sameProject ? task.wbs || (projectRows && projectWbsNumbers(projectRows)[task.id])
    : projectRows && nextProjectWbs(projectRows);
  const projects = directory.projects.filter(
    (project) => !project.archived || (remote ? project.id === task?.projectId : project.name === task?.project),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(saving || checkingSeries)return;
    const form = new FormData(event.currentTarget);
    if (progressOnly && task) {
      await submitTask({ ...task, subtasks, status: form.get("status") as Status });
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
    const date = String(form.get("date") || "");
    const finish = String(form.get("endDate") || "");
    const time = String(form.get("time") || "");
    const endTime = String(form.get("endTime") || "");
    if ((time || endTime) && (!date || !finish || finish < date)) { reportFieldError(namedField(event.currentTarget, time ? "time" : "endTime"), "Choose a date range for the task times."); return; }
    if (date && time && endTime && `${finish || date}T${endTime}` <= `${date}T${time}`) { reportFieldError(namedField(event.currentTarget, "endTime"), "End must be after start."); return; }
    if (dispatch && date !== finish) { reportFieldError(namedField(event.currentTarget,"endTime"),"Dispatch must start and end on the same day."); return; }
    await submitTask(readTaskForm(event.currentTarget));
  }
  async function submitTask(next:Task){dirty.current=true;setSubmitting(true);try{await onSave(next);}finally{setSubmitting(false);}}
  function readTaskForm(element:HTMLFormElement):Task {
    const form=new FormData(element);
    if(progressOnly&&task)return {...task,subtasks,status:derivedStatus};
    const projectValue=String(form.get("project") || ""),date=String(form.get("date") || ""),finish=String(form.get("endDate") || "");
    return {
      ...task,dispatch,repeat,seriesVersions:series?.map(({id,version})=>({id,version})),id:taskId,title:String(form.get("title") || "").trim(),description:description.trim(),descriptionDoc,color,
      subtasks:subtasks.map(item=>({...item,title:item.title.trim()})),status:task ? derivedStatus : "To do",priority:(form.get("priority") || source?.priority || "Low") as Task["priority"],
      assignee:canAssign ? String(form.get("assignee") || "") : userId || "",
      project:projectValue ? remote ? directory.projects.find(project=>project.id===projectValue)?.name || "Project" : projectValue : "No project",projectId:remote ? projectValue : undefined,
      phase:sameProject ? task.phase : "",
      wbs:sameProject ? task.wbs : (!remote && wbs) || "",
      date,time:String(form.get("time") || ""),endTime:String(form.get("endTime") || ""),endDate:finish,dueDate:!task || finish!==initialEndDate ? finish : task.dueDate || "",
    };
  }
  useEffect(()=>{const preventLoss=(event:BeforeUnloadEvent)=>{if(dirty.current){event.preventDefault();event.returnValue="";}};window.addEventListener("beforeunload",preventLoss);return ()=>window.removeEventListener("beforeunload",preventLoss);},[]);

  const [draftStatus,setDraftStatus]=useState<Status>(source?.status || "To do");
  const derivedStatus=checklistStatus(draftStatus,subtasks),allChecked=subtasks.length>0&&subtasks.every(item=>item.done);
  const statusField = <>{allChecked && <input type="hidden" name="status" value={derivedStatus} />}<FormField label="Status"><NativeSelect name={allChecked ? undefined : "status"} disabled={saving || allChecked} autoFocus={progressOnly} value={derivedStatus} onChange={event=>{dirty.current=true;setDraftStatus(event.target.value as Status);}}>
    {STATUSES.map(item => <option key={item} disabled={item === "Done" && subtasks.some(item=>!item.done)}>{item}</option>)}
  </NativeSelect></FormField></>;
  const priorityField = <FormField label="Priority"><PrioritySelect name="priority" onValueChange={()=>{dirty.current=true;}} disabled={progressOnly || saving} defaultValue={source?.priority ?? "Low"} /></FormField>;
  const assigneeField = canAssign && <FormField variant="footer" label="Assignee"><SearchPicker disabled={saving} compact icon={<UserRound aria-hidden="true" className="size-3.5 shrink-0" />} aria-label="Assignee" name="assignee" onValueChange={()=>{dirty.current=true;}} title="Choose an assignee" searchLabel="Search members" closeLabel="Close assignee picker" noneLabel="Unassigned" emptyMessage="No members found." defaultValue={task?.assignee ?? (template && members.some(member => member.id === template.assignee) ? template.assignee : undefined) ?? initialAssignee ?? members[0]?.id ?? ""} options={members.map(person => ({ value: person.id, label: person.name }))} /></FormField>;
  const selectedProject = source ? source.projectId || "" : initialProject || "";
  const projectField = <FormField variant="footer" label="Project"><SearchPicker compact icon={<FolderClosed aria-hidden="true" className="size-3.5 shrink-0" />} aria-label="Project" name="project" closeLabel="Close project picker" emptyMessage="No projects found." title="Choose a project" searchLabel="Search projects" disabled={progressOnly || saving} onValueChange={value=>{dirty.current=true;setChosenProject(value);
    const next=directory.projects.find(p=>p.id===value);
    if(dispatchForm && next && (!dispatchForm.clientId || dispatchForm.clientId===planningProject?.clientId) &&
      (!dispatchForm.client || dispatchForm.client===planningProject?.clientName || dispatchForm.clientId===planningProject?.clientId))
      setDispatch({...dispatchForm,clientId:"",client:next.clientName || "",site:next.siteAddress || "",contact:"",phone:""});
    }} defaultValue={remote ? selectedProject && projects.some(project => project.id === selectedProject) ? selectedProject : "" : source ? source.project === "No project" ? "" : source.project : initialProject || ""} options={projects.map(project => ({ value: remote ? project.id : project.name, label: project.name }))} /></FormField>;
  const taskFields = <>
        <FormField label="Task name"><Input
            name="title"
            onChange={()=>{dirty.current=true;}}
            readOnly={progressOnly || saving}
            required
            maxLength={150}
            defaultValue={task?.title ?? (template ? `${template.title.slice(0,143)} (copy)` : "")}
            placeholder="What needs to get done?"
            autoFocus={!progressOnly}
          />
        </FormField>
        <FormField label="Description">{progressOnly ? <div role="textbox" aria-label="Description" aria-readonly="true" tabIndex={0} className="rounded-md border border-border p-3"><RichTextView doc={descriptionDoc} text={description} /></div> : <RichTextEditor doc={descriptionDoc} text={description} disabled={saving} onChange={(doc, text) => { dirty.current=true;setDescriptionDoc(doc); setDescription(text); }} />}</FormField>
        <input type="hidden" name="description" value={description} />
        <div className={task && !progressOnly ? "grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>{task && !progressOnly && statusField}{priorityField}<FormField label="Color"><TaskColorPicker value={color} onChange={value=>{dirty.current=true;setColor(value);}} disabled={progressOnly || saving} /></FormField></div>
        <div className="grid gap-3 sm:grid-cols-[1.6fr_1fr_1fr]">
          <FormField label="Date range" required={datesRequired}><DateRangePicker required={datesRequired} allowDeadline={!datesRequired} start={startDate} end={endDate} disabled={progressOnly || saving}
            onChange={(from,to)=>{dirty.current=true;setStartDate(from);setEndDate(to);}} /></FormField>
          <FormField label="Start time"><TimePicker name="time" required={timesRequired} onChange={event=>{dirty.current=true;setClock(event.target.value);}} disabled={progressOnly || saving}
              data-revalidate-with="dispatchEnabled" data-required-with="endTime" data-required-message="Choose a start time."
              defaultValue={task?.time ?? initialTime ?? ""} aria-description={timeHint}
            /></FormField>
          <FormField label={<span className="flex items-center gap-2">End time<span title={timeHint}><Info aria-hidden="true" className="size-4 text-muted-foreground" /></span></span>}><TimePicker name="endTime" required={timesRequired} onChange={event=>{dirty.current=true;setFinishClock(event.target.value);}} disabled={progressOnly || saving} data-revalidate-with="date,endDate,time,dispatchEnabled"
              data-required-with="time" data-required-message="Choose an end time." aria-description={timeHint}
              defaultValue={task?.endTime ?? initialEndTime ?? ""}
            /></FormField>
        </div>
  </>;
  return (
    <FormDialog title={task ? "Task details" : "Create a task"} closeLabel="Close task editor" busy={saving} onClose={onClose} className="sm:max-w-2xl" headerActions={!task && remote && canAssign ? <RepeatSettings value={repeat} disabled={saving} onChange={value=>{dirty.current=true;setRepeat(value)}}/> : task && <><Button type="button" variant="ghost" size="icon" aria-label="Duplicate task" title="Duplicate task" disabled={saving} className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => onDuplicate(task)}><Copy aria-hidden="true" /></Button>{remote && <Button type="button" variant="ghost" size="icon" disabled={saving} aria-label="View task history" title="View task history" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => setHistoryOpen(true)}><History aria-hidden="true" /></Button>}</>}>
      <form onSubmit={submit} className="space-y-5">
        {progressOnly && <div className="space-y-4 rounded-lg border border-border bg-muted/50 p-4">
          <p className="font-medium wrap-anywhere">{task?.title}</p>
          {statusField}
        </div>}
        {progressOnly ? <Accordion type="single" collapsible className="rounded-lg border border-border px-4">
          <AccordionItem value="details"><AccordionTrigger>View task details and schedule</AccordionTrigger><AccordionContent className="space-y-5">{taskFields}</AccordionContent></AccordionItem>
        </Accordion> : taskFields}
        {remote && canAssign && <fieldset disabled={saving} className="min-w-0 space-y-4">
          <DispatchFields schedule={schedule} date={startDate} endDate={endDate} start={clock} end={finishClock} taskId={task?.id} project={planningProject} value={dispatch} onChange={value=>{dirty.current=true;setDispatch(value)}}/>
        </fieldset>}
        {progressOnly && task?.dispatch && <DispatchReadOnly value={task.dispatch}/>}
        {(!progressOnly || subtasks.length > 0) && <ChecklistEditor wbsPrefix={wbs || undefined} items={subtasks} onChange={items=>{dirty.current=true;setSubtasks(items);}} progressOnly={progressOnly} disabled={saving} />}
        {canAssign && task?.seriesId && task.status!=="Done" && <div className="space-y-2 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>Repeatable task</strong>
            <Button type="button" variant="outline" disabled={saving || checkingSeries} pending={checkingSeries}
              onClick={()=>series ? setSeries(undefined) : void checkSeries()}>
              {series ? "Edit only this task" : "Edit this and following tasks"}
            </Button>
          </div>
          {series && <p role="status">Updating {series.length} unfinished tasks through {series.at(-1)?.day || "the end of the series"}. Status and subtasks change only on this task.</p>}
          {seriesError && <p role="status" className="text-muted-foreground">{seriesError}</p>}
        </div>}
        {progressError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Could not save checkbox changes. {progressError.message}</span><Button type="button" variant="outline" disabled={saving} onClick={()=>void retryProgress(progressError.id)}>Retry</Button><Button type="button" variant="ghost" disabled={saving} onClick={()=>discardProgress(progressError.id)}>Discard</Button></div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {conflict && <Button type="button" variant="outline" disabled={saving} onClick={() => { dirty.current=false;onClose(); void refresh(); }}>Reload latest task</Button>}
        <FormDialogFooter spread controlsClassName="gap-2">
          <div className={task || !canAssign ? "flex min-w-0 flex-1 items-center gap-1.5" : "flex min-w-0 flex-1 basis-full items-center gap-1.5 min-[380px]:basis-0"}>{assigneeField}{projectField}</div>
          <Button type="submit" className="ml-auto" disabled={checkingSeries} pending={saving} pendingLabel={task ? "Saving…" : "Creating…"}>
            <Check size={16} />
            {progressOnly ? "Save progress" : series ? "Save series" : task ? "Save" : "Create task"}
          </Button>
        </FormDialogFooter>
      </form>
      {historyOpen && task && <TaskHistoryDialog taskId={task.id} title={task.title} onClose={() => setHistoryOpen(false)} />}
    </FormDialog>
  );
}
