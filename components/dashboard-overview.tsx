"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useUrlQuery, replaceUrlQuery } from "./use-url-query";
import { plannedOnDate, workspaceToday, overviewWork } from "@/lib/workspace-client";
import { TodayOperations } from "./today-operations";
import { TaskDateNavigation } from "./task-date-navigation";
import { ArrowUpRight, CalendarDays, CheckCheck, Clock3, FolderClosed, Pause, Users, AlertCircle, UserRoundX, type LucideIcon } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { TaskStatus } from "./task-views";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { useTaskActions } from "./task-actions";
import { cn } from "@/lib/utils";

function SummaryGrid({ stats }: { stats: { label: string; value: number | null; icon: LucideIcon; note?: string; progress?: number; href?: string; tone?: "success" }[] }) {
  return <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4" aria-label="Workspace summary">{stats.map(stat => <article className="stat-card min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 text-card-foreground sm:space-y-4 sm:p-5" key={stat.label}>
    <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-sm text-muted-foreground wrap-anywhere">{stat.label}</span><span className={cn("hidden rounded-lg p-2 sm:inline-flex",stat.tone==="success" ? "bg-status-success/10 text-status-success" : "bg-primary/10 text-primary")}><stat.icon aria-hidden="true" className="size-5" /></span></div>
    <strong className="block text-3xl font-semibold text-foreground tabular-nums">{stat.href ? <Link prefetch={false} href={stat.href} aria-label={`View ${stat.label.toLowerCase()}`} title={`View ${stat.label.toLowerCase()}`} className="rounded-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-ring">{stat.value === null ? "—" : String(stat.value).padStart(2,"0")}</Link> : stat.value === null ? "—" : String(stat.value).padStart(2,"0")}</strong>
    {stat.progress !== undefined && <Progress aria-label={`${stat.label} progress`} value={stat.progress} tone={stat.tone} className="h-1.5" />}
    {stat.note && <p className="text-xs text-muted-foreground">{stat.note}</p>}
  </article>)}</section>;
}

export function TaskSummary({ today }: { today: string }) {
  const {summaryFor}=useWorkspaceData();
  const summary=summaryFor(today.slice(0,7));
  const completed=summary?.completed || 0;
  const progress=summary?.total ? Math.round(completed / summary.total * 100) : 0;
  return <div className="space-y-4">
    <p className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays aria-hidden="true" className="size-4" />{new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(today + "T12:00:00"))}</p>
    <SummaryGrid stats={[
      { label: "Total tasks", value: summary?.total ?? null, icon: FolderClosed },
      { label: "In progress", value: summary?.inProgress ?? null, icon: Clock3 },
      { label: "Completed", value: completed, icon: CheckCheck, progress, note: `${progress}% completed` },
      { label: "On hold", value: summary?.onHold ?? null, icon: Pause },
    ]} />
  </div>;
}

export function TaskOverviewPanels({ today, onCalendar, onEdit }: { today: string; onCalendar: () => void; onEdit: (task: Task) => void }) {
  const { directory,summaryFor } = useWorkspaceData();
  const summary=summaryFor(today.slice(0,7));
  const tasks = useWorkspaceTasks();
  const todayTasks = tasks.filter(task => plannedOnDate(task,today)).sort((a, b) => a.time.localeCompare(b.time));
  return <section className="grid min-w-0 gap-4 xl:grid-cols-2" aria-label="Today's work and team progress">
    <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
      <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Today’s tasks</h2><Button variant="ghost" size="icon" aria-label="Open calendar" title="Open calendar" onClick={onCalendar}><ArrowUpRight aria-hidden="true" /></Button></div>
      {todayTasks.length ? <div className="divide-y divide-border">{todayTasks.slice(0, 4).map(task => <Button variant="ghost" className="h-auto min-h-14 w-full justify-start gap-3 px-1 py-3 text-left whitespace-normal" key={task.id} onClick={() => onEdit(task)}>
        <span className="shrink-0 text-xs text-muted-foreground">{task.time || "Any time"}</span><span className="min-w-0 flex-1"><strong className="block font-medium wrap-anywhere">{task.title}</strong><span className="mt-1 block text-xs text-muted-foreground">{directory.members.find(member => member.id === task.assignee)?.name || "Unassigned"}</span></span><TaskStatus status={task.status} />
      </Button>)}</div> : <p className="py-6 text-sm text-muted-foreground">No tasks scheduled for today.</p>}
    </article>
    <article className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground">
      <h2 className="text-base font-semibold">Team progress</h2>
      {!directory.members.length && <p className="text-sm text-muted-foreground">No team members yet.</p>}
      {directory.members.map(member => {
        const assigned=summary?.members[member.id] || {total:0,done:0};
        const done=assigned.done;
        return <div className="flex items-center gap-3" key={member.id}>
          <Avatar aria-hidden="true"><AvatarFallback>{member.initials}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1 space-y-2"><p className="text-sm font-medium wrap-anywhere">{member.name}</p><Progress aria-label={`${member.name} completion`} value={assigned.total ? done / assigned.total * 100 : 0} className="h-1.5" /><p className="text-xs text-muted-foreground">{done} of {assigned.total} completed</p></div>
        </div>;
      })}
    </article>
  </section>;
}

const overviewDate = (date: string) => new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export function AdminOverview() {
  const { directory, tasks, summaryFor, ensureMonth } = useWorkspaceData();
  const actions = useTaskActions();
  const params = useUrlQuery();
  const today = workspaceToday(directory.settings.timezone);
  const requested = params.get("month");
  const month = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(requested || "") ? requested! : today.slice(0, 7);
  useEffect(() => { void ensureMonth(month); }, [month, ensureMonth]);
  const summary = summaryFor(month);
  const monthLabel = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const link = (extra = "") => `/tasks?view=table&month=${month}${extra}`;
  const work = overviewWork(tasks, month, today);
  const projects = directory.projects.filter(project => !project.archived && project.status !== "Completed");
  const projectRows = [...directory.projects.filter(project => !project.archived)].sort((a, b) => {
    const overdueA = summary?.projects[a.id]?.overdue || summary?.projects[a.name]?.overdue || 0;
    const overdueB = summary?.projects[b.id]?.overdue || summary?.projects[b.name]?.overdue || 0;
    return Number(a.status === "Completed") - Number(b.status === "Completed") || overdueB - overdueA || (a.targetDate || "9999").localeCompare(b.targetDate || "9999") || a.name.localeCompare(b.name);
  });
  const taskList = (kind: "overdue" | "upcoming") => {
    const overdue = kind === "overdue";
    const rows = overdue ? work.overdue.map(task => ({ task, date: task.dueDate! })) : work.upcoming;
    return <section aria-label={overdue ? "Overdue tasks" : "Today and upcoming tasks"} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
      <div className="flex min-h-14 items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">{overdue ? <AlertCircle aria-hidden="true" className="size-4 text-destructive" /> : <CalendarDays aria-hidden="true" className="size-4 text-primary" />}{overdue ? "Overdue tasks" : "Today & upcoming"}</h2>
        <Button variant="ghost" size="icon" asChild aria-label={overdue ? "View all overdue tasks" : "View month's tasks"} title={overdue ? "View all overdue tasks" : "View month's tasks"}><Link prefetch={false} href={overdue ? link("&deadline=overdue") : link()}><ArrowUpRight aria-hidden="true" /></Link></Button>
      </div>
      {!summary ? <div role="status" className="space-y-3 p-4"><span className="sr-only">Loading tasks</span><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : rows.length ? <div className="divide-y divide-border">{rows.slice(0, 5).map(({ task, date }) => <Button key={task.id} variant="ghost" className="h-auto min-h-20 w-full justify-start rounded-none px-4 py-3 text-left whitespace-normal" onClick={() => actions.open(task)}>
        <span className="min-w-0 flex-1 space-y-1"><span className="block font-medium wrap-anywhere">{task.title}</span><span className="block text-xs text-muted-foreground wrap-anywhere">{[task.project, directory.members.find(member => member.id === task.assignee)?.name || "Unassigned"].filter(Boolean).join(" · ")}</span><span className={cn("block text-xs", overdue ? "text-destructive" : "text-primary")}>{date === today ? "Today" : overviewDate(date)}{task.time && !overdue ? ` · ${task.time}` : ""}</span></span><TaskStatus status={task.status} />
      </Button>)}</div> : <p className="px-4 py-8 text-sm text-muted-foreground">{overdue ? "No overdue tasks in this workload." : "No upcoming tasks in this workload."}</p>}
    </section>;
  };
  return <div className="space-y-5">
    <TaskDateNavigation value={month + "-01"} today={today} label="Overview month" previousLabel="Previous overview month" nextLabel="Next overview month" onChange={value => { const query = new URLSearchParams(window.location.search); query.set("month", value.slice(0, 7)); replaceUrlQuery(window.location.pathname, query); }} />
    <SummaryGrid stats={[
      { label: "Team members", value: directory.members.filter(member => member.active).length, icon: Users, href: "/admin/users", note: "Company-wide · active" },
      { label: "Active projects", value: projects.length, icon: FolderClosed, href: "/admin/projects", note: "Company-wide · unfinished" },
      { label: "Tasks", value: summary?.total ?? null, icon: Clock3, href: link(), note: `${monthLabel} workload` },
      { label: "Completed", value: summary?.completed ?? null, icon: CheckCheck, href: link("&status=Done"), tone: "success", progress: summary ? (summary.total ? Math.round(summary.completed / summary.total * 100) : 0) : undefined, note: summary ? `${summary.total ? Math.round(summary.completed / summary.total * 100) : 0}% complete · ${monthLabel}` : monthLabel },
    ]} />
    <TodayOperations />
    <section aria-label="Monthly workload" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-sm font-semibold">{monthLabel} workload</h2><span className="text-xs text-muted-foreground">Includes earlier unfinished tasks</span></div>
      <div aria-label="Tasks needing attention" className="grid gap-3 sm:grid-cols-3">
        {[{ label: "Overdue", value: summary?.overdue, href: link("&deadline=overdue"), icon: AlertCircle, color: "border-destructive/20 bg-destructive/5 text-destructive" }, { label: "In progress", value: summary?.inProgress, href: link("&status=In%20progress"), icon: Clock3, color: "border-primary/20 bg-primary/5 text-primary" }, { label: "Unassigned", value: summary?.unassigned, href: link("&user=__unassigned"), icon: UserRoundX, color: "border-status-warning/20 bg-status-warning/5 text-status-warning" }].map(item => <Button key={item.label} variant="outline" className={cn("h-auto justify-start gap-3 p-4", item.color)} asChild><Link prefetch={false} href={item.href}><item.icon aria-hidden="true" /><span>{item.label}</span><strong className="ml-auto text-lg tabular-nums">{item.value ?? "—"}</strong><ArrowUpRight aria-hidden="true" /></Link></Button>)}
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">{taskList("overdue")}{taskList("upcoming")}</div>
    </section>
    <section aria-label="Project progress" className="min-w-0 overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
      <div className="flex items-center justify-between gap-2 px-4 py-3"><div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-sm font-semibold">Project progress</h2><span className="text-xs text-muted-foreground">Full project history</span></div><Button variant="ghost" size="icon" asChild aria-label="View all projects" title="View all projects"><Link prefetch={false} href="/admin/projects"><ArrowUpRight aria-hidden="true" /></Link></Button></div>
      <Table containerProps={{ role: "region", "aria-label": "Project progress table", tabIndex: 0 }} className="min-w-[660px]">
        <TableHeader><TableRow><TableHead>Project</TableHead><TableHead>Status</TableHead><TableHead>Completion</TableHead><TableHead>Target date</TableHead><TableHead className="text-right">Overdue</TableHead></TableRow></TableHeader>
        <TableBody>{projectRows.slice(0, 8).map(project => {
          const counts = summary?.projects[project.id] || summary?.projects[project.name];
          const total = counts?.total || 0, done = counts?.done || 0, percent = total ? Math.round(done / total * 100) : 0;
          return <TableRow key={project.id}>
            <TableCell className="max-w-64 whitespace-normal"><Link prefetch={false} href={`/admin/projects?project=${encodeURIComponent(project.id)}`} className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring wrap-anywhere">{project.name}</Link></TableCell>
            <TableCell><Badge variant={project.status === "Completed" ? "done" : project.status === "In progress" ? "progress" : project.status === "On hold" ? "hold" : "secondary"}>{project.status || "Planning"}</Badge></TableCell>
            <TableCell className="min-w-40">{summary ? <div className="space-y-1.5"><div className="flex justify-between gap-3 text-xs tabular-nums"><span>{done}/{total}</span><span>{percent}%</span></div><Progress aria-label={`${project.name} completion`} value={percent} className="h-1.5" /></div> : <Skeleton className="h-7" />}</TableCell>
            <TableCell className={cn("whitespace-nowrap text-xs", project.targetDate && project.targetDate < today && project.status !== "Completed" && "text-destructive")}>{project.targetDate ? overviewDate(project.targetDate) : "Not set"}</TableCell>
            <TableCell className="text-right">{summary ? (counts?.overdue ? <Badge variant="outline" className="border-destructive/20 bg-destructive/5 text-destructive">{counts.overdue}</Badge> : <span className="text-muted-foreground">0</span>) : "—"}</TableCell>
          </TableRow>;
        })}{!projectRows.length && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No projects yet.</TableCell></TableRow>}</TableBody>
      </Table>
      {projectRows.length > 8 && <p className="px-4 py-2 text-xs text-muted-foreground">Showing 8 of {projectRows.length} projects · overdue work first</p>}
      <p className="px-4 py-2 text-xs text-muted-foreground sm:hidden">Scroll sideways for project details.</p>
    </section>
  </div>;
}
