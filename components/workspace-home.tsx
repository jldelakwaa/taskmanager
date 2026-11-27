"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { WorkspaceDataProvider, useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { useMarketingTheme } from "./marketing-theme";
import { SignOutButton } from "./sign-out-button";
import { DailyReports } from "./daily-reports";
import { TaskHistory } from "./task-history";
import {
  WORKSPACE_ROUTES,
  type WorkspaceSection,
} from "@/lib/workspace-navigation";
import type { WorkspaceAccess } from "@/lib/workspace-access";
import { localId } from "@/lib/local-id";
import "@/app/workspace.css";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowDown,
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
  Moon,
  Sun,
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
    <WorkspaceDataProvider scope={props.routed ? "workspace" : "public"} remote={props.access?.mode === "authenticated"}>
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
  const canManage = !remote || role !== "Member";
  const members = directory.members;
  const router = useRouter();
  const params = useSearchParams();
  const { theme, setTheme } = useMarketingTheme();
  const tasks = useWorkspaceTasks();
  const [page, setPage] = useState<Page>(initialPage);
  const [view, setView] = useState<View>(
    initialPage === "calendar" ? "calendar" : "board",
  );
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [status, setStatus] = useState("all");
  const selectedDate = params.get("date");
  const [reportDate, setReportDate] = useState(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) && Number.isFinite(Date.parse(selectedDate)) && new Date(selectedDate).toISOString().slice(0, 10) === selectedDate ? selectedDate : today);
  const [month, setMonth] = useState(today.slice(0, 7) + "-01");
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [newTaskStatus, setNewTaskStatus] = useState<Status>("To do");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [dropTarget, setDropTarget] = useState<Status | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pageTitle = navItems.find((item) => item.id === page)!.label;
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
      router.push(WORKSPACE_ROUTES[next] + (date ? `?date=${encodeURIComponent(date)}${next === "reports" ? "&view=planned" : ""}` : ""));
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

  return (
    <div className="workspace-app" data-theme={theme}>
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
        <Link href="/" className="brand-logo" aria-label="Coliconstruct home">
          <Image
            src="/brand/coliconstruct-logo.png"
            alt="Coliconstruct Engineering Services"
            width={2135}
            height={736}
            priority
          />
        </Link>
        <div className="workspace-identity">
          <div className="workspace-symbol">
            <LayoutGrid size={19} />
          </div>
          <div>
            <strong>{directory.settings.name}</strong>
            <span>Team workspace</span>
          </div>
          <span className="workspace-yellow-dot" />
        </div>
        <div className="sidebar-label">WORKSPACE</div>
        <nav className="sidebar-nav">
          {visibleNav.map((item) => (
            <button
              key={item.id}
              className={page === item.id ? "active" : ""}
              onClick={() => navigate(item.id)}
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
        <div className="sidebar-label team-label">
          YOUR TEAM <span>{members.length}</span>
        </div>
        <div className="sidebar-team">
          {members.map((person) => (
            <div key={person.id}>
              <Avatar id={person.id} small />
              <span>{person.name}</span>
              <span className="member-online" title="Sample team member" />
            </div>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="preview-note">
            <Sparkles size={18} />
            <strong>
              {access?.mode === "authenticated"
                ? "Company workspace"
                : "A preview of what’s next"}
            </strong>
            <p>{remote ? "Shared tasks and progress for your team." : "Explore with sample tasks. Changes stay in this browser."}</p>
            <span className="preview-note-tag">{remote ? "SHARED WORKSPACE" : "PREVIEW WORKSPACE"}</span>
          </div>
          {!routed && (
            <Link href="/dashboard" className="workspace-open-link">
              Open full workspace <ArrowUpRight size={14} />
            </Link>
          )}
          <Link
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
          </Link>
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
          <div className="breadcrumb">
            Workspace <ChevronRight size={14} />
            <span>{pageTitle}</span>
          </div>
          {isTaskPage && page !== "reports" && (
            <label className="global-search">
              <Search size={17} />
              <input
                ref={searchRef}
                aria-label="Search tasks"
                placeholder="Search anything…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <kbd>Ctrl K</kbd>
            </label>
          )}
          <span className="preview-indicator">
            <span />
            {remote ? "Shared" : "Preview"}
          </span>
          <button
            className="workspace-theme-button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>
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
              <div className="eyebrow">
                <span /> A LITTLE CLARITY. A LOT OF PROGRESS.
              </div>
              <h1>
                {page === "overview" ? "Your work, in focus." : pageTitle}
              </h1>
              <p>
                {page === "overview"
                  ? "A clear plan for today. A little more progress every day."
                  : page === "calendar"
                    ? "Make time for the work that matters."
                    : page === "reports"
                      ? "A daily view of what’s on everyone’s plate."
                      : page === "team"
                        ? "The people behind your team’s progress."
                        : page === "settings"
                          ? "Make the workspace feel right for you."
                          : page === "admin"
                            ? "Keep the people, projects, and workspace in order."
                            : "Everything your team is working toward, in one place."}
              </p>
            </div>
            {isTaskPage && canManage && (
              <button className="primary-button" onClick={() => openNew()} disabled={saving || !directory.projects.some(project => !project.archived)} title={!directory.projects.some(project => !project.archived) ? "Create a project in Administration first" : undefined}>
                <Plus size={18} />
                New task
              </button>
            )}
          </div>
          {remote && <div className="workspace-sync-row">
            <span>{saving ? "Saving…" : refreshing ? "Refreshing…" : "Changes are saved to your company workspace."}</span>
            <button className="secondary-button" disabled={saving || refreshing} onClick={() => void refresh()}>Refresh data</button>
          </div>}
          {dataError && <div role="alert" className="workspace-notice">{dataError}</div>}
          {remote && canManage && !directory.projects.some(project => !project.archived) && <div className="workspace-notice">Create an active project in Administration before adding tasks.</div>}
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
                <span className="sample-label">{remote ? "Tasks you can access" : "Sample team & tasks"}</span>
              </div>
              <section className="stats-grid" aria-label="Task summary">
                {[
                  {
                    label: "Total tasks",
                    value: tasks.length,
                    icon: FolderClosed,
                    color: "blue",
                    note: "Across your workspace",
                  },
                  {
                    label: "In progress",
                    value: tasks.filter((task) => task.status === "In progress")
                      .length,
                    icon: Clock3,
                    color: "sky",
                    note: "Moving things forward",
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
                    note: "Waiting for the next step",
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
                    <div className="stat-note">
                      {stat.label === "Completed" && (
                        <span className="tiny-progress">
                          <span style={{ width: `${progress}%` }} />
                        </span>
                      )}
                      {stat.note}
                    </div>
                  </article>
                ))}
              </section>
            </>
          )}

          {!isTaskPage && children}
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
                    {page === "overview"
                      ? "Team tasks"
                      : page === "reports"
                        ? "Team daily report"
                        : page === "calendar"
                          ? "Team calendar"
                          : "All tasks"}
                    {page !== "reports" && <span className="section-count">{visibleCount}</span>}
                  </h2>
                  {page === "overview" && <p>Small steps. Shared progress.</p>}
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
                        onClick={() => setView(tab.id)}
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
                  </label>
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
                  {(query || assignee !== "all" || status !== "all") && (
                    <button
                      className="clear-filters"
                      onClick={() => {
                        setQuery("");
                        setAssignee("all");
                        setStatus("all");
                      }}
                    >
                      Clear filters <X size={12} />
                    </button>
                  )}
                </div>
                <span className="toolbar-hint">
                  {view === "board" && page !== "calendar"
                      ? "Drag a task to update its status"
                      : `${filtered.length} tasks in view`}
                </span>
              </div>}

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
                <div className="task-table-scroll">
                  <table className="task-table">
                    <thead>
                      <tr>
                        <th>Task name</th>
                        <th>Assignee</th>
                        <th>Status</th>
                        <th>Priority</th>
                        <th>
                          Scheduled date <ArrowDown size={12} />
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
                                )?.name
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
                          <td>{displayDate(task.date, today)}</td>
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
                    <p>A little structure for your day.</p>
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
                    <p>Every contribution moves us forward.</p>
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
          <footer className="workspace-footer">
            <span>Built around your work. Designed for your team.</span>
            <span>
              COLICONSTRUCT <span className="footer-dot">•</span> TASK MANAGER
            </span>
          </footer>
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
  const { directory, remote, role, saving, error, conflict, refresh } = useWorkspaceData();
  const progressOnly = remote && role === "Member";
  const members = directory.members.filter(
    (member) => member.active || member.id === task?.assignee,
  );
  const projects = directory.projects.filter(
    (project) => !project.archived || (remote ? project.id === task?.projectId : project.name === task?.project),
  );
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (progressOnly && task) {
      await onSave({ ...task, status: form.get("status") as Status });
      return;
    }
    const title = String(form.get("title") ?? "").trim();
    if (!title) {
      (
        event.currentTarget.elements.namedItem("title") as HTMLInputElement
      ).focus();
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
    <dialog
      ref={dialog}
      onCancel={event => { if (saving) event.preventDefault(); else onClose(); }}
      onClick={(event) => {
        if (!saving && event.target === event.currentTarget) onClose();
      }}
      className="task-dialog"
      aria-labelledby="task-dialog-title"
    >
      <form onSubmit={submit}>
        <header>
          <div>
            <span className="eyebrow">A STEP FORWARD</span>
            <h2 id="task-dialog-title">
              {task ? "Task details" : "Create a task"}
            </h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close task editor"
            disabled={saving}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <label>
          Task name
          <input
            name="title"
            readOnly={progressOnly}
            required
            maxLength={150}
            defaultValue={task?.title ?? ""}
            placeholder="What needs to get done?"
            autoFocus
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            readOnly={progressOnly}
            rows={3}
            maxLength={2000}
            defaultValue={task?.description ?? ""}
            placeholder="Add a little context for your team…"
          />
        </label>
        <div className="form-row">
          <label>
            Assignee
            <select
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
            </select>
          </label>
          <label>
            Project
            <select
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
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Status
            <select name="status" defaultValue={task?.status ?? initialStatus}>
              {STATUSES.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" disabled={progressOnly} defaultValue={task?.priority ?? "Medium"}>
              {["High", "Medium", "Low"].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Scheduled date
            <input
              name="date"
              disabled={progressOnly}
              type="date"
              required={!remote}
              defaultValue={task?.date ?? initialDate}
            />
          </label>
          <label>
            Time
            <input
              name="time"
              disabled={progressOnly}
              type="time"
              defaultValue={task?.time ?? (remote ? "" : "09:00")}
            />
          </label>
        </div>
        {remote && <>
          <p className="workspace-form-note">Times use {directory.settings.timezone}. Leave the time blank for an all-day task.</p>
          <div className="form-row">
            <label>End time<input name="endTime" type="time" disabled={progressOnly} defaultValue={task?.endTime ?? ""} /></label>
            <label>End date (if different)<input name="endDate" type="date" disabled={progressOnly} defaultValue={task?.endDate && task.endDate !== task.date ? task.endDate : ""} /></label>
          </div>
          <label>Due date<input name="dueDate" type="date" disabled={progressOnly} defaultValue={task?.dueDate ?? ""} /></label>
        </>}
        {remote && task && <TaskHistory taskId={task.id} version={task.version} />}
        {error && <p role="alert" className="dialog-error">{error}</p>}
        {conflict && <button type="button" className="secondary-button" disabled={saving} onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</button>}
        <footer>
          <span>{remote ? "Saved to your company workspace." : "Saved in this browser’s preview."}</span>
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            <Check size={16} />
            {task ? "Save changes" : "Create task"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
