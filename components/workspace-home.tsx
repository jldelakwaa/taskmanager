"use client";
import {ContactRound,CalendarClock} from "lucide-react";
import {DispatchSummary,DispatchFields,RepeatFields} from "./dispatch-fields";

import {hasTaskDraftChanges,discardTaskDraft,parseTaskDrafts,readTaskDrafts,storeTaskDraft,subscribeTaskDrafts,type TaskDraft} from "@/lib/task-drafts";
import { checklistStatus } from "@/lib/task-checklist-status.mjs";
import type { ProgressChange } from "@/lib/task-progress-queue";
import { projectWbsNumbers } from "@/lib/workspace-client";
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
import { TaskAssignmentShortcuts, TaskBoard, TaskCalendar, TaskFilters } from "./task-views";
import { TaskMonth } from "./task-month";
import { TaskDaily } from "./task-daily";
import { ChecklistEditor } from "./task-checklist";
import { WorkspaceShell } from "./workspace-shell";
import { TaskSummary, TaskOverviewPanels } from "./dashboard-overview";
import { Badge } from "./ui/badge";
import "@/app/company.css";
import {
  useEffect,useMemo,useSyncExternalStore,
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
const companyIcons: Record<string, LucideIcon> = {directory:ContactRound,availability:CalendarClock,overview:LayoutDashboard,projects:FolderClosed,tasks:ListTodo,team:Users,reports:FileChartColumn,settings:Settings2};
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
  const { directory, saveTasks, remote, role, userId, saving, refreshing, error: dataError,enqueueProgress,progressPending,progressErrors,retryProgress,discardProgress, refresh, ensureMonth, loadTask, loadingTasks } = useWorkspaceData();
  const draftScope=remote ? `${directory.settings.companyId}:${userId}:${role}` : "";
  const draftRaw=useSyncExternalStore(subscribeTaskDrafts,()=>readTaskDrafts(draftScope),()=>"[]");
  const drafts=useMemo(()=>parseTaskDrafts(draftRaw),[draftRaw]);
  const [recoveredDraft,setRecoveredDraft]=useState<TaskDraft|null>(null);
  const [discardingDraft,setDiscardingDraft]=useState<TaskDraft|null>(null);
  async function restoreDraft(draft:TaskDraft){
    if(draft.base&&!await loadTask(draft.base.id))return;
    setRecoveredDraft(draft);setEditing(draft.base);openedTask.current=draft.base?.id || null;
  }
  const router = useRouter();
  const pathname = usePathname();
  const [navigating, startNavigation] = useTransition();
  const params = useUrlQuery();
  const tasks = useWorkspaceTasks();
  const [previewPage, setPage] = useState<Page>(initialPage);
  const page = routed ? (Object.entries(WORKSPACE_ROUTES).find(([, route]) => pathname === route || pathname.startsWith(route + "/"))?.[0] as Page | undefined) ?? initialPage : previewPage;
  const [selectedView, setView] = useState<{ path: string; view: View }>({ path: pathname, view: page === "overview" ? "board" : "calendar" });
  const requestedView = params.get("view");
  const view: View = page === "calendar" ? "calendar" : ["table", "daily", "calendar", "board"].includes(requestedView || "") ? requestedView as View : selectedView.path === pathname ? selectedView.view : page === "overview" ? "board" : "calendar";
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
  const currentNav = roleNav.find(item => item.href === pathname);
  const pageTitle = remote ? currentNav?.label || (page === "settings" ? "Account preferences" : "Tasks") : navItems.find((item) => item.id === page)!.label;
  const isTaskPage = ["overview", "tasks", "calendar", "reports"].includes(
    page,
  );
  const visibleNav = navItems.filter(item => item.id !== "settings").filter((item) =>
    routed
      ? item.id !== "admin" || (remote ? role === "Admin" : access?.isAdmin)
      : ["overview", "tasks", "calendar", "reports"].includes(item.id),
  );
  const showFilters = view === "table" || view === "board";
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
    setRecoveredDraft(null);setDuplicateFrom(undefined);setNewDefaults(defaults);
    setEditing(null);
  }

  function changeStatus(id: string, nextStatus: Status) {
    save(
      tasks.map((task) =>
        task.id === id ? { ...task, status: nextStatus } : task,
      ),tasks.find(task=>task.id===id),
    );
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
  function openTask(task: Task) { setRecoveredDraft(null);openedTask.current=task.id;setEditing(task);updateUrl({task:task.id}); }
  function closeTask() { setRecoveredDraft(null);setEditing(undefined);openedTask.current=null;updateUrl({task:null}); }
  function duplicateTask(task: Task) { if (saving) return;setDuplicateFrom(task);setNewDefaults({date: today});setEditing(null);updateUrl({task:null}); }
  function changeView(nextView: View) {
    if (nextView === view) return;
    setView({ path: pathname, view: nextView });
    if (showFilters && (nextView === "table" || nextView === "board")) {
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
      id: item.href, label: item.label, icon: companyIcons[item.icon], active: pathname === item.href, href: item.href,
      select: () => { if (item.href === "/tasks") setView({ path: item.href, view: "calendar" }); startNavigation(() => router.push(item.href)); },
    })) : visibleNav.map(item => ({ id: item.id, label: item.label, icon: item.icon, active: page === item.id, href: routed ? WORKSPACE_ROUTES[item.id] : undefined, count: item.id === "tasks" ? tasks.length : undefined, select: () => navigate(item.id) }))}
      headerActions={!isTaskPage ? refreshAction : undefined} taskMode={isTaskPage && page !== "reports"} calendarMode={calendarMode} navigating={navigating} showSearch={false} query={query} onQuery={setQuery} searchRef={searchRef}>
          {drafts.length>0 && editing===undefined && !saving && !progressPending(drafts[drafts.length-1].task.id) && <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"><span className="min-w-0 flex-1 truncate">Unsaved draft: {drafts[drafts.length-1].task.title || "New task"}{drafts.length>1 ? ` (+${drafts.length-1})` : ""}</span><Button variant="outline" size="sm" onClick={()=>void restoreDraft(drafts[drafts.length-1])}>Review draft</Button><Button variant="ghost" size="icon" aria-label="Discard saved task draft" title="Discard saved task draft" onClick={()=>setDiscardingDraft(drafts[drafts.length-1])}><X aria-hidden="true" /></Button></div>}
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
            <TaskFilters refreshAction={refreshAction} searchRef={searchRef} actions={<><span className="sr-only" role="status">{saving ? "Saving…" : refreshing ? "Refreshing…" : ""}</span><CreateButton item="Task" onClick={() => openNew()} disabled={saving} /></>} assignmentActions={assignmentActions} sticky={!calendarMode && (page === "tasks" || page === "calendar")} heading={page === "overview" ? "Team tasks" : undefined} count={filtered.length} view={view} calendarOnly={page === "calendar"} onView={changeView} month={page === "tasks" && (view === "board" || view === "table") ? month : undefined} includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} today={today} onMonth={changeMonth} query={query} onQuery={value => {setQuery(value);updateUrl({q:value});}} project={projectFilter} onProject={value => {setProjectFilter(value);updateUrl({project:value});}} assignee={assignee} onAssignee={value => {setAssignee(value);updateUrl({user:value});}} status={status} onStatus={value => {setStatus(value);updateUrl({status:value});}} deadline={deadline} onDeadline={value => {changeDeadline(value);updateUrl({deadline:value});}} onClear={() => { setQuery(""); setAssignee("all"); setStatus("all"); setDeadline("all"); setProjectFilter("all");updateUrl({q:null,user:null,status:null,deadline:null,project:null}); }} />
            {loadingTasks && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Loading tasks…</p>}
            {page === "calendar" || view === "calendar" ? <TaskCalendar includeEarlier={includeEarlier} onIncludeEarlier={setIncludeEarlier} assignmentActions={calendarAssignmentActions} tasks={filtered} today={today} month={month} onMonth={changeMonth} onEdit={openTask} onReschedule={updateTask} onNew={(date, endDate, time, endTime) => openNew({ date, endDate, time, endTime })} onReport={date => { setReportDate(date); navigate("reports", date); }} />
              : view === "daily" ? <TaskDaily assignmentActions={assignmentActions} tasks={filtered} today={today} date={dailyDate} onDate={value => {setDailyDate(value);updateUrl({date:value});}} onEdit={openTask} onUpdate={updateTask} onNew={(date, assignee) => openNew({ date, assignee })} />
              : view === "table" ? <TaskMonth tasks={filtered} today={today} assignmentActions={page !== "tasks" ? assignmentActions : undefined} onEdit={openTask} onUpdate={updateTask} />
              : <TaskBoard tasks={filtered} today={today} onEdit={openTask} onNew={() => openNew()} onStatus={changeStatus} onUpdate={updateTask} />}
          </section>)}

          {page === "overview" && !calendarMode && <TaskOverviewPanels today={today} onCalendar={() => navigate("calendar")} onEdit={openTask} />}
          {!remote && !calendarMode && <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-5 text-xs text-muted-foreground"><span>Demo data stays in this browser.</span><span>COLICONSTRUCT · TASK MANAGER</span></footer>}
      {discardingDraft && <FormDialog title="Discard saved draft?" closeLabel="Keep saved draft" onClose={()=>setDiscardingDraft(null)}><p className="text-sm">Remove the unsaved changes for {discardingDraft.task.title || "this task"} from this device?</p><FormDialogFooter><Button variant="destructive" onClick={()=>{discardTaskDraft(draftScope,discardingDraft.task.id);setDiscardingDraft(null);}}>Discard draft</Button></FormDialogFooter></FormDialog>}
      {editing !== undefined && (!editing || !remote || role === "Admin" || tasks.some(task => task.id === editing.id && task.assignee === userId)) && (
        <TaskDialog
          key={editing?.id || "new-task"}
          task={editing}
          draft={recoveredDraft?.task}
          draftScope={draftScope}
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
            ){discardTaskDraft(draftScope,task.id);closeTask();}
          }}
        />
      )}
    </WorkspaceShell></TaskActionsProvider>
  );
}

function TaskDialog({
  task,draft,draftScope,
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
  task: Task | null;draft?:Task;draftScope:string;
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
  const [,setDraftRevision]=useState(0);
  const [submitting,setSubmitting]=useState(false);
  const saving=workspaceSaving || submitting;
  const progressError=progressErrors.find(item=>item.id===task?.id);
  const source=draft || task || template;
  const [draftId]=useState(()=>draft?.id || task?.id || localId());
  const formRef=useRef<HTMLFormElement>(null);
  const dirty=useRef(false);
  const wroteDraft=useRef(false);
  const [draftStorageFailed,setDraftStorageFailed]=useState(false);
  const [description, setDescription] = useState(source?.description || "");
  const [descriptionDoc, setDescriptionDoc] = useState(source?.descriptionDoc || null);
  const [color, setColor] = useState<NonNullable<Task["color"]>>(source?.color || "blue");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [subtasks, setSubtasks] = useState(draft?.subtasks ?? task?.subtasks ?? template?.subtasks?.map(item => ({...item,id:localId(),done:false})) ?? []);
  const progressOnly = remote && role === "Member" && !!task;
  const canAssign = !remote || role === "Admin";
  const initialEndDate = task?.endDate || task?.dueDate || "";
  const [startDate, setStartDate] = useState(draft?.date ?? task?.date ?? initialDate);
  const [endDate, setEndDate] = useState(draft ? draft.endDate || draft.dueDate || "" : task ? initialEndDate : initialFinish || initialDate);
  const [dispatch,setDispatch]=useState(source?.dispatch);
  const [repeat,setRepeat]=useState(draft?.repeat);
  const [clock,setClock]=useState(draft?.time ?? task?.time ?? initialTime ?? "");
  const [finishClock,setFinishClock]=useState(draft?.endTime ?? task?.endTime ?? initialEndTime ?? "");
  const timeHint = `All day if blank · ${directory.settings.timezone || "Asia/Manila"}`;

  const members = directory.members.filter(
    (member) => member.active || member.id === task?.assignee,
  );
  const [wbs,setWbs]=useState(draft?.wbs ?? task?.wbs ?? "");
  const [chosenProject,setChosenProject]=useState(remote ? source ? source.projectId || "" : initialProject || "" : source ? source.project === "No project" ? "" : source.project : initialProject || "");
  const planningProject=directory.projects.find(project=>remote ? project.id===chosenProject : project.name===chosenProject);
  const showPlanning=!!planningProject && canAssign && !progressOnly;
  const projects = directory.projects.filter(
    (project) => !project.archived || (remote ? project.id === task?.projectId : project.name === task?.project),
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();if(saving)return;
    await submitDraft(event);
  }
  async function submitDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    if (date && finish && finish < date) { reportFieldError(namedField(event.currentTarget, "endDate"), "End date must be on or after start date."); return; }
    if (date && time && endTime && `${finish || date}T${endTime}` <= `${date}T${time}`) { reportFieldError(namedField(event.currentTarget, "endTime"), "End must be after start."); return; }
    await submitTask(readDraft(event.currentTarget));
  }
  async function submitTask(next:Task){dirty.current=true;persistDraft();setSubmitting(true);try{await onSave(next);}finally{setSubmitting(false);}}
  function readDraft(element:HTMLFormElement):Task {
    const form=new FormData(element);
    if(progressOnly&&task)return {...task,subtasks,status:derivedStatus};
    const projectValue=String(form.get("project") || ""),date=String(form.get("date") || ""),finish=String(form.get("endDate") || "");
    return {
      ...task,dispatch,repeat,id:draftId,title:String(form.get("title") || "").trim(),description:description.trim(),descriptionDoc,color,
      subtasks:subtasks.map(item=>({...item,title:item.title.trim()})),status:task ? derivedStatus : "To do",priority:(form.get("priority") || source?.priority || "Low") as Task["priority"],
      assignee:canAssign ? String(form.get("assignee") || "") : userId || "",
      project:projectValue ? remote ? directory.projects.find(project=>project.id===projectValue)?.name || "Project" : projectValue : "No project",projectId:remote ? projectValue : undefined,
      phase:showPlanning ? String(form.get("phase") || "").trim() : task&&(remote ? projectValue===task.projectId : projectValue===task.project) ? task.phase || "" : "",
      wbs:showPlanning ? String(form.get("wbs") || "").trim() : task&&(remote ? projectValue===task.projectId : projectValue===task.project) ? task.wbs || "" : "",
      date,time:String(form.get("time") || ""),endTime:String(form.get("endTime") || ""),endDate:finish,dueDate:!task || finish!==initialEndDate ? finish : task.dueDate || "",
    };
  }
  function persistDraft(){if(saving||!draftScope||!dirty.current||!formRef.current)return;const value=readDraft(formRef.current);if(task&&!hasTaskDraftChanges(task,value)){if(wroteDraft.current){discardTaskDraft(draftScope,draftId);wroteDraft.current=false;}return;}const stored=storeTaskDraft(draftScope,task,value);if(stored)wroteDraft.current=true;if(stored===draftStorageFailed)setDraftStorageFailed(!stored);}
  useEffect(()=>{persistDraft();});
  useEffect(()=>{const preventLoss=(event:BeforeUnloadEvent)=>{if(dirty.current){event.preventDefault();event.returnValue="";}};window.addEventListener("beforeunload",preventLoss);return ()=>window.removeEventListener("beforeunload",preventLoss);},[]);

  const [draftStatus,setDraftStatus]=useState<Status>(source?.status || "To do");
  const derivedStatus=checklistStatus(draftStatus,subtasks),allChecked=subtasks.length>0&&subtasks.every(item=>item.done);
  const statusField = <>{allChecked && <input type="hidden" name="status" value={derivedStatus} />}<FormField label="Status"><NativeSelect name={allChecked ? undefined : "status"} disabled={saving || allChecked} autoFocus={progressOnly} value={derivedStatus} onChange={event=>{dirty.current=true;setDraftStatus(event.target.value as Status);}}>
    {STATUSES.map(item => <option key={item} disabled={item === "Done" && subtasks.some(item=>!item.done)}>{item}</option>)}
  </NativeSelect></FormField></>;
  const priorityField = <FormField label="Priority"><PrioritySelect name="priority" onValueChange={()=>{dirty.current=true;setDraftRevision(value=>value+1);}} disabled={progressOnly || saving} defaultValue={source?.priority ?? "Low"} /></FormField>;
  const assigneeField = canAssign && <FormField variant="footer" label="Assignee"><SearchPicker disabled={saving} compact icon={<UserRound aria-hidden="true" className="size-3.5 shrink-0" />} aria-label="Assignee" name="assignee" onValueChange={()=>{dirty.current=true;setDraftRevision(value=>value+1);}} title="Choose an assignee" searchLabel="Search members" closeLabel="Close assignee picker" noneLabel="Unassigned" emptyMessage="No members found." defaultValue={draft?.assignee ?? task?.assignee ?? (template && members.some(member => member.id === template.assignee) ? template.assignee : undefined) ?? initialAssignee ?? members[0]?.id ?? ""} options={members.map(person => ({ value: person.id, label: person.name }))} /></FormField>;
  const selectedProject = source ? source.projectId || "" : initialProject || "";
  const projectField = <FormField variant="footer" label="Project"><SearchPicker compact icon={<FolderClosed aria-hidden="true" className="size-3.5 shrink-0" />} aria-label="Project" name="project" closeLabel="Close project picker" emptyMessage="No projects found." title="Choose a project" searchLabel="Search projects" disabled={progressOnly || saving} onValueChange={value=>{dirty.current=true;setChosenProject(value);
    const next=directory.projects.find(p=>p.id===value);
    if(dispatch && !dispatch.clientId && next)setDispatch({...dispatch,
      client:!dispatch.client || dispatch.client===planningProject?.clientName ? next.clientName || "" : dispatch.client,
      site:!dispatch.site || dispatch.site===planningProject?.siteAddress ? next.siteAddress || "" : dispatch.site});
    }} defaultValue={remote ? selectedProject && projects.some(project => project.id === selectedProject) ? selectedProject : "" : source ? source.project === "No project" ? "" : source.project : initialProject || ""} options={projects.map(project => ({ value: remote ? project.id : project.name, label: project.name }))} /></FormField>;
  const taskFields = <>
        <FormField label="Task name"><Input
            name="title"
            onChange={()=>{dirty.current=true;setDraftRevision(value=>value+1);}}
            readOnly={progressOnly || saving}
            required
            maxLength={150}
            defaultValue={draft?.title ?? task?.title ?? (template ? `${template.title.slice(0,143)} (copy)` : "")}
            placeholder="What needs to get done?"
            autoFocus={!progressOnly}
          />
        </FormField>
        {showPlanning && <div className="grid gap-4 sm:grid-cols-2"><FormField label="Phase"><Input name="phase" onChange={()=>{dirty.current=true;setDraftRevision(value=>value+1);}} maxLength={80} defaultValue={source?.phase || ""} placeholder="e.g. Site preparation" disabled={saving} /></FormField><FormField label="WBS"><Input name="wbs" maxLength={60} pattern="[0-9]{1,4}(\.[0-9]{1,4}){0,7}" title="Use numbers separated by dots, such as 1.2.3" value={wbs} onChange={event=>{dirty.current=true;setWbs(event.target.value);}} placeholder="e.g. 1.1" disabled={saving} /></FormField></div>}
        <FormField label="Description">{progressOnly ? <div role="textbox" aria-label="Description" aria-readonly="true" tabIndex={0} className="rounded-md border border-border p-3"><RichTextView doc={descriptionDoc} text={description} /></div> : <RichTextEditor doc={descriptionDoc} text={description} disabled={saving} onChange={(doc, text) => { dirty.current=true;setDescriptionDoc(doc); setDescription(text); }} />}</FormField>
        <input type="hidden" name="description" value={description} />
        <div className={task && !progressOnly ? "grid gap-4 sm:grid-cols-3" : "grid gap-4 sm:grid-cols-2"}>{task && !progressOnly && statusField}{priorityField}<FormField label="Color"><TaskColorPicker value={color} onChange={value=>{dirty.current=true;setColor(value);}} disabled={progressOnly || saving} /></FormField></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-4">
          <FormField label="Start date"><Input
              name="date" type="date" disabled={progressOnly || saving}
              data-required-with="time,endTime" data-required-message="Choose a start date for the task times."
              value={startDate} onChange={event => { dirty.current=true;const next = event.target.value; if (endDate === startDate) setEndDate(next); setStartDate(next); }}
            /></FormField>
          <FormField label="End date"><Input name="endDate" type="date" disabled={progressOnly || saving} data-revalidate-with="date"
              data-required-with="time,endTime" data-required-message="Choose an end date for the task times."
              value={endDate} onChange={event => {dirty.current=true;setEndDate(event.target.value);}}
            /></FormField>
          </div>
          <div className="space-y-4">
          <FormField label="Start time"><TimePicker name="time" onChange={event=>{dirty.current=true;setClock(event.target.value);}} disabled={progressOnly || saving}
              data-required-with="endTime" data-required-message="Choose a start time."
              defaultValue={draft?.time ?? task?.time ?? initialTime ?? ""} aria-description={timeHint}
            /></FormField>
          <FormField label={<span className="flex items-center gap-2">End time<span title={timeHint}><Info aria-hidden="true" className="size-4 text-muted-foreground" /></span></span>}><TimePicker name="endTime" onChange={event=>{dirty.current=true;setFinishClock(event.target.value);}} disabled={progressOnly || saving} data-revalidate-with="date,endDate,time"
              data-required-with="time" data-required-message="Choose an end time." aria-description={timeHint}
              defaultValue={draft?.endTime ?? task?.endTime ?? initialEndTime ?? ""}
            /></FormField>
          </div>
        </div>
  </>;
  return (
    <FormDialog title={task ? "Task details" : "Create a task"} closeLabel="Close task editor" busy={saving} onClose={onClose} className="sm:max-w-2xl" headerActions={task && <><Button type="button" variant="ghost" size="icon" aria-label="Duplicate task" title="Duplicate task" disabled={saving} className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => onDuplicate(task)}><Copy aria-hidden="true" /></Button>{remote && <Button type="button" variant="ghost" size="icon" disabled={saving} aria-label="View task history" title="View task history" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => setHistoryOpen(true)}><History aria-hidden="true" /></Button>}</>}>
      <form ref={formRef} onSubmit={submit} className="space-y-5">
        {progressOnly && <div className="space-y-4 rounded-lg border border-border bg-muted/50 p-4">
          <p className="font-medium wrap-anywhere">{task?.title}</p>
          {statusField}
        </div>}
        {progressOnly ? <Accordion type="single" collapsible className="rounded-lg border border-border px-4">
          <AccordionItem value="details"><AccordionTrigger>View task details and schedule</AccordionTrigger><AccordionContent className="space-y-5">{taskFields}</AccordionContent></AccordionItem>
        </Accordion> : taskFields}
        {remote && canAssign && <fieldset disabled={saving} className="min-w-0 space-y-4">
          {!task && <RepeatFields value={repeat} onChange={value=>{dirty.current=true;setRepeat(value)}}/>}
          <DispatchFields date={startDate} endDate={endDate} start={clock} end={finishClock} taskId={task?.id} project={planningProject} value={dispatch} onChange={value=>{dirty.current=true;setDispatch(value)}}/>
        </fieldset>}
        {progressOnly && task?.dispatch && <DispatchSummary value={task.dispatch}/>}
        {(!progressOnly || subtasks.length > 0) && <ChecklistEditor wbsPrefix={chosenProject ? wbs || (task && (!remote || projectLoaded(chosenProject)) ? projectWbsNumbers(tasks.filter(item=>remote ? item.projectId===chosenProject : item.project===chosenProject))[task.id] : undefined) : undefined} items={subtasks} onChange={items=>{dirty.current=true;setSubtasks(items);}} progressOnly={progressOnly} disabled={saving} />}
        {draftStorageFailed && <p role="alert" className="text-sm text-destructive">Device recovery is unavailable. Keep this page open until your task saves.</p>}
        {progressError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive"><span>Could not save checkbox changes. {progressError.message}</span><Button type="button" variant="outline" disabled={saving} onClick={()=>void retryProgress(progressError.id)}>Retry</Button><Button type="button" variant="ghost" disabled={saving} onClick={()=>discardProgress(progressError.id)}>Discard</Button></div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {conflict && <Button type="button" variant="outline" disabled={saving} onClick={() => { dirty.current=false;discardTaskDraft(draftScope,draftId);onClose(); void refresh(); }}>Discard draft and reload</Button>}
        <FormDialogFooter spread controlsClassName="gap-2">
          <div className={task || !canAssign ? "flex min-w-0 flex-1 items-center gap-1.5" : "flex min-w-0 flex-1 basis-full items-center gap-1.5 min-[380px]:basis-0"}>{assigneeField}{projectField}</div>
          <Button type="submit" className="ml-auto" pending={saving} pendingLabel={task ? "Saving…" : "Creating…"}>
            <Check size={16} />
            {progressOnly ? "Save progress" : task ? "Save" : "Create task"}
          </Button>
        </FormDialogFooter>
      </form>
      {historyOpen && task && <TaskHistoryDialog taskId={task.id} title={task.title} onClose={() => setHistoryOpen(false)} />}
    </FormDialog>
  );
}
