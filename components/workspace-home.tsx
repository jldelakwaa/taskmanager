"use client";

import { namedField, reportFieldError } from "@/lib/form-validation";
import { BrandLogo } from "./brand-logo";
import { CompanyLogo } from "./company-logo";
import { ThemeToggle } from "./theme-toggle";
import Link from "next/link";
import { companyLanding, companyNavigation, companyRoleLabel } from "@/lib/role-navigation.mjs";
import { redirect, usePathname, useRouter, useSearchParams } from "next/navigation";
import { WorkspaceDataProvider, useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { useMarketingTheme } from "./marketing-theme";
import { SignOutButton } from "./sign-out-button";
import { DailyReports } from "./daily-reports";
import { TaskHistory } from "./task-history";
import { FormDialog, FormDialogFooter } from "./form-dialog";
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
import { taskDeadline } from "@/lib/workspace-client";
import { ArchivedTasks } from "./archived-tasks";
import "@/app/workspace.css";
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
  ArrowUpRight,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock3,
  Flag,
  FolderClosed,
  GripVertical,
  LayoutDashboard,
  LayoutGrid,
  ListTodo,
  LogIn,
  Menu,
  MoreHorizontal,
  Pause,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Users,
  X,
  FileChartColumn,
  Settings2,
  ShieldCheck,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import {
  calendarDays,
  displayDate,
  STATUSES,
  statusClass,
  type Status,
  type Task,
} from "@/lib/preview-tasks";

type Page = WorkspaceSection;
type View = "board" | "table" | "calendar";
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
const STATUS_ICONS = {
  "To do": Circle,
  "In progress": Clock3,
  Done: CheckCheck,
  "On Hold": Pause,
};

function Avatar({ id, small = false }: { id: string; small?: boolean }) {
  const {
    directory: { members },
  } = useWorkspaceData();
  const person = members.find((member) => member.id === id) ?? {
    name: "Unassigned",
    initials: "?",
    color: "blue",
  };
  return (
    <span
      className={`avatar avatar-${person.color}${small ? " avatar-small" : ""}`}
      title={person.name}
    >
      {person.initials}
    </span>
  );
}

function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`status-badge ${statusClass(status)}`}>
      <span />
      {status}
    </span>
  );
}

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
  const { directory, saveTasks, remote, role, saving, refreshing, error: dataError, refresh } = useWorkspaceData();
  const canManage = !remote || role === "Admin";
  const members = directory.members;
  const router = useRouter();
  const pathname = usePathname();
  const [navigating, startNavigation] = useTransition();
  const params = useSearchParams();
  const { theme } = useMarketingTheme();
  const tasks = useWorkspaceTasks();
  const [previewPage, setPage] = useState<Page>(initialPage);
  const page = routed ? (Object.entries(WORKSPACE_ROUTES).find(([, route]) => pathname === route || pathname.startsWith(route + "/"))?.[0] as Page | undefined) ?? initialPage : previewPage;
  const [selectedView, setView] = useState<View>(
    initialPage === "calendar" || params.get("view") === "calendar" ? "calendar" : "board",
  );
  const view = page === "calendar" || params.get("view") === "calendar" ? "calendar" : selectedView;
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [status, setStatus] = useState("all");
  const [deadline, setDeadline] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const selectedDate = params.get("date");
  const [reportDate, setReportDate] = useState(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) && new Date(selectedDate).toISOString().slice(0, 10) === selectedDate ? selectedDate : today);
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [newTaskStatus, setNewTaskStatus] = useState<Status>("To do");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [dropTarget, setDropTarget] = useState<Status | null>(null);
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
      (assignee === "all" || task.assignee === assignee) &&
      (status === "all" || task.status === status) &&
      (projectFilter === "all" || task.project === projectFilter) &&
      (deadline === "all" || taskDeadline(task, today) === deadline) &&
      `${task.title} ${task.description} ${task.project}`
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const completed = tasks.filter((task) => task.status === "Done").length;
  const visibleCount =
    page === "reports"
      ? filtered.filter((task) => task.date === reportDate).length
      : filtered.length;
  const progress = tasks.length
    ? Math.round((completed / tasks.length) * 100)
    : 0;
  const todayTasks = tasks
    .filter((task) => task.date === today)
    .sort((a, b) => a.time.localeCompare(b.time));

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function navigate(next: Page, date?: string) {
    if (routed) {
      startNavigation(() => router.push(WORKSPACE_ROUTES[next] + (date ? `?date=${encodeURIComponent(date)}${next === "reports" ? "&view=planned" : ""}` : "")));
      setSidebarOpen(false);
      return;
    }
    setPage(next);
    setSidebarOpen(false);
    if (next === "calendar") setView("calendar");
    if (next === "tasks" && view === "calendar") setView("table");
  }

  async function save(next: Task[]) {
    try {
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

  function openNew(nextStatus: Status = "To do") {
    if (!canManage || saving || !directory.projects.some(project => !project.archived)) return;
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

  function shiftMonth(direction: number) {
    const date = new Date(month + "T12:00:00");
    date.setMonth(date.getMonth() + direction);
    setMonth(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`,
    );
  }

  if (page === "admin" && routed && (remote ? role !== "Admin" : !access?.isAdmin)) {
    if (remote) redirect(companyLanding(role));
    return <AccessStatus state="restricted" email={access?.email} />;
  }

  return (
    <div className="workspace-app" data-theme={theme} data-company-id={remote?directory.settings.companyId:undefined}>
      {navigating && <div className="workspace-navigation-progress" role="status">Opening page…</div>}
      {sidebarOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        className={`workspace-sidebar ${sidebarOpen ? "is-open" : ""}`}
        aria-label="Workspace navigation"
      >
        <Link href={remote?companyLanding(role):"/"} className="brand-logo" aria-label={remote?"Company home":"Coliconstruct home"}>
          {remote?<CompanyLogo name={directory.settings.name} url={directory.settings.logoUrl}/>:<BrandLogo priority />}
        </Link>
        <div className="workspace-identity"><div><strong>{remote ? companyRoleLabel(role) : directory.settings.name}</strong></div></div>
        <nav className="sidebar-nav">
          {remote ? roleNav.map(item => {
            const Icon = companyIcons[item.icon];
            const active = pathname === item.href;
            return <button key={item.href} className={active ? "active" : ""} aria-current={active ? "page" : undefined} onClick={() => { startNavigation(() => router.push(item.href)); setSidebarOpen(false); }} onMouseEnter={() => router.prefetch(item.href)}><Icon size={19}/><span>{item.label}</span></button>;
          }) : visibleNav.map((item) => (
            <button
              key={item.id}
              className={page === item.id ? "active" : ""}
              onClick={() => navigate(item.id)}
              onMouseEnter={() => { if (routed) router.prefetch(WORKSPACE_ROUTES[item.id]); }}
              onFocus={() => { if (routed) router.prefetch(WORKSPACE_ROUTES[item.id]); }}
              aria-current={page === item.id ? "page" : undefined}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "tasks" && (
                <span className="nav-count">{tasks.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {remote && <details className="workspace-account-menu"><summary>{access?.name || "Account"}</summary><div>
            <Link href="/account">Account settings</Link>
            {(access?.companyCount || 0) > 1 && <Link href="/companies?switch=1">Switch company</Link>}
            {access?.platformAdmin && <Link href="/platform">Platform Admin</Link>}
          </div></details>}
          {!remote && <p className="preview-note">Changes in this demo stay in your browser.</p>}
          {!remote && <Link
            className="sidebar-signin"
            href={access?.mode === "authenticated" ? "/settings" : "/sign-in"}
          >
            <span className="signin-avatar">
              <Users size={18} />
            </span>
            <span>
              <strong>
                {access?.mode === "authenticated"
                  ? access.name
                  : "Your team, together"}
              </strong>
              <small>
                {access?.mode === "authenticated"
                  ? "Account preferences"
                  : "Sign in to your account"}
              </small>
            </span>
            <LogIn size={17} />
          </Link>}
        </div>
      </aside>

      <div className="workspace-main">
        <header className="workspace-topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            <Menu size={21} />
          </button>
          <span className="workspace-mobile-context">{remote ? directory.settings.name : "Task Manager"}</span>
          {isTaskPage && page !== "reports" && (
            <label className="global-search">
              <Search size={17} />
              <input
                ref={searchRef}
                aria-label="Search tasks"
                placeholder="Search tasks…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )}
          {!remote && <ThemeToggle className="workspace-theme-button" />}
          {access?.mode === "authenticated" ? (
            <div className="workspace-signed-in">
              <span>{access.name}</span>
              <SignOutButton />
            </div>
          ) : (
            <Link className="topbar-signin" href="/sign-in">
              Sign In <ArrowUpRight size={15} />
            </Link>
          )}
        </header>

        <main className="workspace-content" id="main-content">
          <div className="page-heading">
            <div>
              <h1>
                {pageTitle}
                {!remote && <span className="demo-badge">Demo</span>}
              </h1>

            </div>
            <div className="workspace-heading-actions">
            {remote && <>
              <span role="status">{saving ? "Saving…" : refreshing ? "Refreshing…" : ""}</span>
              <button className="secondary-button" aria-label="Refresh data" title="Refresh" disabled={saving || refreshing} onClick={() => void refresh()}><RefreshCw size={16}/></button>
            </>}
            {isTaskPage && canManage && (
              <button className="primary-button" onClick={() => openNew()} disabled={saving || !directory.projects.some(project => !project.archived)} title={!directory.projects.some(project => !project.archived) ? "Create a project in Projects first" : undefined}>
                <Plus size={18} />
                New task
              </button>
            )}
            </div>
          </div>
          {dataError && <div role="alert" className="workspace-notice">{dataError}</div>}
          {notice && (
            <div role="alert" className="workspace-notice">
              {notice}
              <button
                aria-label="Dismiss message"
                onClick={() => setNotice("")}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {page === "overview" && (
            <>
              <div className="overview-intro">
                <span>
                  <CalendarDays size={15} />
                  {new Intl.DateTimeFormat("en", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  }).format(new Date(today + "T12:00:00"))}
                </span>
              </div>
              <section className="stats-grid" aria-label="Task summary">
                {[
                  {
                    label: "Total tasks",
                    value: tasks.length,
                    icon: FolderClosed,
                    color: "blue",
                    note: "",
                  },
                  {
                    label: "In progress",
                    value: tasks.filter((task) => task.status === "In progress")
                      .length,
                    icon: Clock3,
                    color: "sky",
                    note: "",
                  },
                  {
                    label: "Completed",
                    value: completed,
                    icon: CheckCheck,
                    color: "green",
                    note: `${progress}% of all tasks`,
                  },
                  {
                    label: "On hold",
                    value: tasks.filter((task) => task.status === "On Hold")
                      .length,
                    icon: Pause,
                    color: "amber",
                    note: "",
                  },
                ].map((stat) => (
                  <article className="stat-card" key={stat.label}>
                    <div className="stat-card-top">
                      <span>{stat.label}</span>
                      <div className={`stat-icon stat-${stat.color}`}>
                        <stat.icon size={19} />
                      </div>
                    </div>
                    <strong>{String(stat.value).padStart(2, "0")}</strong>
                    {stat.note && <div className="stat-note">
                      {stat.label === "Completed" && (
                        <span className="tiny-progress">
                          <span style={{ width: `${progress}%` }} />
                        </span>
                      )}
                      {stat.note}
                    </div>}
                  </article>
                ))}
              </section>

            </>
          )}

          {children}
              {remote && page === "tasks" && <div className="deadline-summary" aria-label="Task deadlines">
                {([{ id: "overdue", label: "Overdue" }, { id: "today", label: "Due today" }] as const).map(item =>
                  <button key={item.id} className={`secondary-button ${deadline === item.id ? "deadline-selected" : ""}`} aria-pressed={deadline === item.id}
                    onClick={() => { setDeadline(deadline === item.id ? "all" : item.id); setQuery(""); setAssignee("all"); setStatus("all"); }}>
                    <Clock3 size={16} />{item.label}: {tasks.filter(task => taskDeadline(task, today) === item.id).length}
                  </button>)}
              </div>}
          {isTaskPage && (
            <section
              className="tasks-section"
              aria-label={
                page === "reports" ? "Daily task report" : "Task workspace"
              }
            >
              <div className="section-heading">
                <div>
                  <h2>
                    {remote ? pageTitle : page === "overview"
                      ? "Team tasks"
                      : page === "reports"
                        ? "Team daily report"
                        : page === "calendar"
                          ? "Team calendar"
                          : "All tasks"}
                    {page !== "reports" && <span className="section-count">{visibleCount}</span>}
                  </h2>
                </div>
                {page !== "reports" && page !== "calendar" && (
                  <div
                    className="view-tabs"
                    role="group"
                    aria-label="Task view"
                  >
                    {(
                      [
                        { id: "board", label: "Board", icon: LayoutGrid },
                        { id: "table", label: "Table", icon: Table2 },
                        {
                          id: "calendar",
                          label: "Calendar",
                          icon: CalendarDays,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        aria-pressed={view === tab.id}
                        className={view === tab.id ? "active" : ""}
                        onClick={() => { setView(tab.id); if (routed && params.has("view")) { const next = new URLSearchParams(params.toString()); next.delete("view"); router.replace(pathname + (next.size ? "?" + next.toString() : "")); } }}
                      >
                        <tab.icon size={15} />
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {page !== "reports" && <div className="task-toolbar">
                <div className="filter-group">
                  <label className="filter-select">
                    <FolderClosed size={15} />
                    <select aria-label="Filter by project" value={projectFilter} onChange={event => setProjectFilter(event.target.value)}>
                      <option value="all">All projects</option>
                      {Array.from(new Set([...directory.projects.map(project => project.name), ...tasks.map(task => task.project)])).sort().map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </label>
                  {canManage && <label className="filter-select">
                    <Users size={15} />
                    <select
                      aria-label="Filter by team member"
                      value={assignee}
                      onChange={(event) => setAssignee(event.target.value)}
                    >
                      <option value="all">All team members</option>
                      {members.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  </label>}
                  <label className="filter-select">
                    <SlidersHorizontal size={15} />
                    <select
                      aria-label="Filter by status"
                      value={status}
                      onChange={(event) => setStatus(event.target.value)}
                    >
                      <option value="all">All statuses</option>
                      {STATUSES.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  {remote && <label className="filter-select">
                    <Clock3 size={15} /><select aria-label="Filter by deadline" value={deadline} onChange={event => setDeadline(event.target.value)}>
                      <option value="all">All deadlines</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option>
                    </select>
                  </label>}
                  {(query || assignee !== "all" || status !== "all" || deadline !== "all" || projectFilter !== "all") && (
                    <button
                      className="clear-filters"
                      onClick={() => {
                        setQuery("");
                        setAssignee("all");
                        setStatus("all");
                        setDeadline("all");
                        setProjectFilter("all");
                      }}
                    >
                      Clear filters <X size={12} />
                    </button>
                  )}
                </div>
              </div>}
              {remote && canManage && page === "tasks" && <ArchivedTasks />}

              {page === "reports" ? (
                <DailyReports key={params.toString()} initialDate={reportDate} routed={routed} onDateChange={setReportDate} onOpenTask={setEditing} />
              ) : page === "calendar" || view === "calendar" ? (
                <div className="calendar-view">
                  <div className="calendar-toolbar">
                    <h3>
                      {new Intl.DateTimeFormat("en", {
                        month: "long",
                        year: "numeric",
                      }).format(new Date(month + "T12:00:00"))}
                    </h3>
                    <div>
                      <button
                        className="secondary-button"
                        onClick={() => setMonth(today.slice(0, 7) + "-01")}
                      >
                        Today
                      </button>
                      <button
                        className="icon-button"
                        aria-label="Previous month"
                        onClick={() => shiftMonth(-1)}
                      >
                        <ChevronLeft size={18} />
                      </button>
                      <button
                        className="icon-button"
                        aria-label="Next month"
                        onClick={() => shiftMonth(1)}
                      >
                        <ChevronRight size={18} />
                      </button>
                    </div>
                  </div>
                  <div className="calendar-scroll">
                    <div className="calendar-grid">
                      {(directory.settings.weekStartsOn === "Monday"
                        ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
                        : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
                      ).map((day) => (
                        <div className="calendar-weekday" key={day}>
                          {day}
                        </div>
                      ))}
                      {calendarDays(
                        month,
                        directory.settings.weekStartsOn === "Monday",
                      ).map((day) => (
                        <div
                          key={day.date}
                          className={`calendar-day ${day.outside ? "outside" : ""} ${day.date === today ? "is-today" : ""}`}
                        >
                          <button
                            className="calendar-date"
                            aria-label={`View report for ${day.date}`}
                            onClick={() => {
                              setReportDate(day.date);
                              navigate("reports", day.date);
                            }}
                          >
                            {day.day}
                          </button>
                          {filtered
                            .filter((task) => task.date === day.date)
                            .map((task) => (
                              <button
                                key={task.id}
                                className={`calendar-event ${statusClass(task.status)}`}
                                onClick={() => setEditing(task)}
                                title={task.title}
                              >
                                <span>{task.time}</span>
                                {task.title}
                              </button>
                            ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : view === "table" ? (
                <div className="task-table-scroll" role="region" aria-label="Tasks table" tabIndex={0}>
                  <table className="task-table">
                    <thead>
                      <tr>
                        <th>Task name</th>
                        <th>Assignee</th>
                        <th>Status</th>
                        <th>Priority</th>
                        <th>
                          Scheduled date
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((task) => (
                        <tr key={task.id}>
                          <td>
                            <button onClick={() => setEditing(task)}>
                              <span
                                className={`task-check ${statusClass(task.status)}`}
                              >
                                {task.status === "Done" && <Check size={12} />}
                              </span>
                              <span>
                                <strong>{task.title}</strong>
                                <small>{task.project}</small>
                              </span>
                            </button>
                          </td>
                          <td>
                            <div className="table-assignee">
                              <Avatar id={task.assignee} small />
                              {
                                members.find(
                                  (person) => person.id === task.assignee,
                                )?.name || "Unassigned"
                              }
                            </div>
                          </td>
                          <td>
                            <StatusBadge status={task.status} />
                          </td>
                          <td>
                            <span
                              className={`priority priority-${task.priority.toLowerCase()}`}
                            >
                              <Flag size={12} />
                              {task.priority}
                            </span>
                          </td>
                          <td>{displayDate(task.date, today)}{remote && task.dueDate && <DeadlineLabel task={task} today={today} />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!filtered.length && (
                    <div className="empty-state">
                      <Search size={24} />
                      <h3>No matching tasks</h3>
                      <p>Try a different search or clear your filters.</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="task-board">
                  {STATUSES.map((column) => {
                    const columnTasks = filtered.filter(
                      (task) => task.status === column,
                    );
                    const Icon = STATUS_ICONS[column];
                    return (
                      <div
                        key={column}
                        className={`board-column column-${statusClass(column)} ${dropTarget === column ? "drag-over" : ""}`}
                        onDragOver={(event) => {
                          event.preventDefault();
                          setDropTarget(column);
                        }}
                        onDragLeave={(event) => {
                          if (
                            !event.currentTarget.contains(
                              event.relatedTarget as Node | null,
                            )
                          )
                            setDropTarget(null);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          const id = event.dataTransfer.getData("text/plain");
                          if (tasks.some((task) => task.id === id))
                            changeStatus(id, column);
                          setDropTarget(null);
                        }}
                      >
                        <div className="column-heading">
                          <Icon size={15} />
                          <h3>{column}</h3>
                          <span>{columnTasks.length}</span>
                          {canManage && <button
                            className="icon-button"
                            aria-label={`Add task to ${column}`}
                            title={`Add task to ${column}`}
                            disabled={saving || !directory.projects.some(project => !project.archived)}
                            onClick={() => openNew(column)}
                          >
                            <Plus size={16} />
                          </button>}
                        </div>
                        <div className="column-cards">
                          {columnTasks.map((task) => (
                            <article
                              key={task.id}
                              className="task-card"
                              draggable={!saving}
                              onDragStart={(event) => {
                                event.dataTransfer.setData(
                                  "text/plain",
                                  task.id,
                                );
                                event.dataTransfer.effectAllowed = "move";
                              }}
                              onDragEnd={() => setDropTarget(null)}
                            >
                              <div className="task-card-top">
                                <span
                                  className={`project-tag project-${task.project === "Engineering" ? "blue" : task.project === "Operations" ? "purple" : "teal"}`}
                                >
                                  {task.project}
                                </span>
                                <button
                                  className="card-menu"
                                  aria-label={`Edit ${task.title}`}
                                  title={`Edit ${task.title}`}
                                  onClick={() => setEditing(task)}
                                >
                                  <MoreHorizontal size={18} />
                                </button>
                              </div>
                              <button
                                className={`task-title ${task.status === "Done" ? "is-completed" : ""}`}
                                onClick={() => setEditing(task)}
                              >
                                {task.title}
                              </button>
                              <p className="task-description">
                                {task.description}
                              </p>
                              {remote && task.dueDate && <DeadlineLabel task={task} today={today} />}
                              <div className="task-card-meta">
                                <span
                                  className={`priority priority-${task.priority.toLowerCase()}`}
                                >
                                  <Flag size={11} />
                                  {task.priority}
                                </span>
                                <label
                                  className="card-status-control"
                                  title="Change task status"
                                >
                                  <GripVertical size={13} />
                                  <select
                                    aria-label={`Status for ${task.title}`}
                                    value={task.status}
                                    onChange={(event) =>
                                      changeStatus(
                                        task.id,
                                        event.target.value as Status,
                                      )
                                    }
                                  >
                                    {STATUSES.map((item) => (
                                      <option key={item}>{item}</option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                              <footer>
                                <span
                                  className={`task-date ${task.date === today && task.status !== "Done" ? "due-today" : ""}`}
                                >
                                  <CalendarDays size={12} />
                                  {displayDate(task.date, today)}
                                </span>
                                <Avatar id={task.assignee} small />
                              </footer>
                            </article>
                          ))}
                          {!columnTasks.length && (
                            <div className="empty-column">
                              {query || assignee !== "all" || status !== "all"
                                ? "No matching tasks"
                                : "A little breathing room."}
                            </div>
                          )}
                          {canManage && <button
                            className="add-column-task"
                            disabled={saving || !directory.projects.some(project => !project.archived)}
                            onClick={() => openNew(column)}
                          >
                            <Plus size={15} />
                            Add task
                          </button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {page === "overview" && (
            <section className="overview-bottom">
              <article className="today-agenda">
                <div className="bottom-card-heading">
                  <div>
                    <h2>On the agenda</h2>
                  </div>
                  <button
                    aria-label="Open calendar"
                    className="icon-button"
                    onClick={() => navigate("calendar")}
                  >
                    <ArrowUpRight size={18} />
                  </button>
                </div>
                {todayTasks.length ? (
                  todayTasks.slice(0, 4).map((task) => (
                    <button
                      className="agenda-item"
                      key={task.id}
                      onClick={() => setEditing(task)}
                    >
                      <time>{task.time || "Any time"}</time>
                      <span
                        className={`agenda-line ${statusClass(task.status)}`}
                      />
                      <span>
                        <strong>{task.title}</strong>
                        <small>
                          {
                            members.find(
                              (person) => person.id === task.assignee,
                            )?.name
                          }
                        </small>
                      </span>
                      <StatusBadge status={task.status} />
                    </button>
                  ))
                ) : (
                  <p className="empty-copy">
                    Your day has room for something new.
                  </p>
                )}
              </article>
              <article className="team-progress">
                <div className="bottom-card-heading">
                  <div>
                    <h2>Better, together.</h2>
                  </div>
                  <Users size={20} />
                </div>
                {members.map((person) => {
                  const assigned = tasks.filter(
                    (task) => task.assignee === person.id,
                  );
                  const done = assigned.filter(
                    (task) => task.status === "Done",
                  ).length;
                  return (
                    <div className="team-progress-row" key={person.id}>
                      <Avatar id={person.id} small />
                      <span>
                        <strong>{person.name}</strong>
                        <span className="person-progress-track">
                          <span
                            style={{
                              width: `${assigned.length ? (done / assigned.length) * 100 : 0}%`,
                            }}
                          />
                        </span>
                      </span>
                      <small>
                        {done}/{assigned.length} done
                      </small>
                    </div>
                  );
                })}
                <div className="team-progress-footer">
                  <span className="yellow-spark">
                    <Sparkles size={14} />
                  </span>
                  Great things happen one task at a time.
                </div>
              </article>
            </section>
          )}
          {!remote && <footer className="workspace-footer">
            <span>Built around your work. Designed for your team.</span>
            <span>
              COLICONSTRUCT <span className="footer-dot">•</span> TASK MANAGER
            </span>
          </footer>}
        </main>
      </div>
      {editing !== undefined && (
        <TaskDialog
          task={editing}
          initialDate={page === "reports" ? selectedDate && Number.isFinite(Date.parse(selectedDate)) ? selectedDate : reportDate : today}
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
    </div>
  );
}

function DeadlineLabel({ task, today }: { task: Task; today: string }) {
  const deadline = taskDeadline(task, today);
  return <span className={`task-deadline task-deadline-${deadline}`}>
    {deadline === "overdue" ? "Overdue · " : deadline === "today" ? "Due today · " : "Due "}{task.dueDate}
  </span>;
}

function TaskDialog({
  task,
  initialDate,
  initialStatus,
  onClose,
  onSave,
}: {
  task: Task | null;
  initialDate: string;
  initialStatus: Status;
  onClose: () => void;
  onSave: (task: Task) => Promise<void>;
}) {
  const { directory, remote, role, saving, error, conflict, refresh, setTaskArchived } = useWorkspaceData();
  const [confirmArchive, setConfirmArchive] = useState(false);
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
      await onSave({ ...task, status: form.get("status") as Status });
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
  return (
    <FormDialog title={task ? "Task details" : "Create a task"} closeLabel="Close task editor" busy={saving} onClose={onClose} className="sm:max-w-xl">
      <form onSubmit={submit} className="space-y-5">
        <FormField label="Task name"><Input
            name="title"
            readOnly={progressOnly}
            required
            maxLength={150}
            defaultValue={task?.title ?? ""}
            placeholder="What needs to get done?"
            autoFocus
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
              defaultValue={task?.assignee ?? members[0]?.id ?? ""}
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
          <FormField label="Status"><NativeSelect name="status" defaultValue={task?.status ?? initialStatus}>
              {STATUSES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </NativeSelect>
          </FormField>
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
          <p className="text-xs leading-relaxed text-muted-foreground">Times use {directory.settings.timezone}. Leave the time blank for an all-day task.</p>
          <div className="grid gap-4 min-[380px]:grid-cols-2">
            <FormField label="End time"><Input name="endTime" type="time" data-required-with="time" data-required-message="Choose an end time." disabled={progressOnly} defaultValue={task?.endTime ?? ""} /></FormField>
            <FormField label="End date (if different)"><Input name="endDate" type="date" disabled={progressOnly} defaultValue={task?.endDate && task.endDate !== task.date ? task.endDate : ""} /></FormField>
          </div>
          <FormField label="Due date"><Input name="dueDate" type="date" disabled={progressOnly} defaultValue={task?.dueDate ?? ""} /></FormField>
        </>}
        {remote && task && <TaskHistory taskId={task.id} version={task.version} />}
        {remote && task && !progressOnly && <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
          {confirmArchive ? <>
            <p>Archive this task? It will leave active views. Its history stays available, and you can restore it from Archived tasks.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="destructive" disabled={saving} onClick={async () => { if (await setTaskArchived(task.id, task.version!, true)) onClose(); }}>Confirm archive</Button>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmArchive(false)}>Keep task</Button>
            </div>
          </> : <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirmArchive(true)}>Archive task</Button>}
        </div>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {conflict && <Button type="button" variant="outline" disabled={saving} onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</Button>}
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving} aria-busy={saving}>
            <Check size={16} />
            {task ? "Save changes" : "Create task"}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
