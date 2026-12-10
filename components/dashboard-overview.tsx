"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarDays, CheckCheck, Clock3, FolderClosed, Pause, Settings2, ShieldCheck, Users, type LucideIcon } from "lucide-react";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { TaskStatus } from "./task-views";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";

function SummaryGrid({ stats }: { stats: { label: string; value: number; icon: LucideIcon; note?: string; progress?: number }[] }) {
  return <section className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-4" aria-label="Workspace summary">{stats.map(stat => <article className="stat-card min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5" key={stat.label}>
    <div className="flex items-center justify-between gap-3"><span className="min-w-0 text-sm text-muted-foreground wrap-anywhere">{stat.label}</span><span className="hidden rounded-lg bg-secondary p-2 text-secondary-foreground sm:inline-flex"><stat.icon aria-hidden="true" className="size-5" /></span></div>
    <strong className="block text-3xl font-semibold text-foreground tabular-nums">{String(stat.value).padStart(2, "0")}</strong>
    {stat.progress !== undefined && <Progress aria-label={`${stat.label} progress`} value={stat.progress} className="h-1.5" />}
    {stat.note && <p className="text-xs text-muted-foreground">{stat.note}</p>}
  </article>)}</section>;
}

export function TaskSummary({ today }: { today: string }) {
  const tasks = useWorkspaceTasks();
  const completed = tasks.filter(task => task.status === "Done").length;
  const progress = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
  return <div className="space-y-4">
    <p className="flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays aria-hidden="true" className="size-4" />{new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(today + "T12:00:00"))}</p>
    <SummaryGrid stats={[
      { label: "Total tasks", value: tasks.length, icon: FolderClosed },
      { label: "In progress", value: tasks.filter(task => task.status === "In progress").length, icon: Clock3 },
      { label: "Completed", value: completed, icon: CheckCheck, progress, note: `${progress}% of all tasks` },
      { label: "On hold", value: tasks.filter(task => task.status === "On Hold").length, icon: Pause },
    ]} />
  </div>;
}

export function TaskOverviewPanels({ today, onCalendar, onEdit }: { today: string; onCalendar: () => void; onEdit: (task: Task) => void }) {
  const { directory } = useWorkspaceData();
  const tasks = useWorkspaceTasks();
  const todayTasks = tasks.filter(task => task.date === today).sort((a, b) => a.time.localeCompare(b.time));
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
        const assigned = tasks.filter(task => task.assignee === member.id);
        const done = assigned.filter(task => task.status === "Done").length;
        return <div className="flex items-center gap-3" key={member.id}>
          <Avatar aria-hidden="true"><AvatarFallback>{member.initials}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1 space-y-2"><p className="text-sm font-medium wrap-anywhere">{member.name}</p><Progress aria-label={`${member.name} completion`} value={assigned.length ? done / assigned.length * 100 : 0} className="h-1.5" /><p className="text-xs text-muted-foreground">{done} of {assigned.length} completed</p></div>
        </div>;
      })}
    </article>
  </section>;
}

export function AdminOverview() {
  const { directory } = useWorkspaceData();
  const tasks = useWorkspaceTasks();
  const completed = tasks.filter(task => task.status === "Done").length;
  return <div className="space-y-5">
    <SummaryGrid stats={[
      { label: "Team members", value: directory.members.length, icon: Users, note: `${directory.members.filter(member => member.active).length} active members` },
      { label: "Administrators", value: directory.members.filter(member => member.active && member.accessRole === "Admin").length, icon: ShieldCheck },
      { label: "Active projects", value: directory.projects.filter(project => !project.archived).length, icon: FolderClosed },
      { label: "Tasks", value: tasks.length, icon: CheckCheck, note: `${completed} completed ${completed === 1 ? "task" : "tasks"}` },
    ]} />
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground"><h2 className="text-base font-semibold">Manage your team</h2>
      <div className="grid gap-3 sm:grid-cols-3">{[{ label: "Team", href: "/admin/users", icon: Users }, { label: "Projects", href: "/admin/projects", icon: FolderClosed }, { label: "Settings", href: "/admin/settings", icon: Settings2 }].map(item => <Button key={item.href} variant="outline" className="h-auto justify-start gap-3 p-4" asChild><Link prefetch={false} href={item.href}><item.icon aria-hidden="true" /><span>{item.label}</span><ArrowUpRight aria-hidden="true" className="ml-auto" /></Link></Button>)}</div>
    </section>
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground"><h2 className="text-base font-semibold">Team roles</h2><div className="flex flex-wrap gap-4">{["Admin", "Member"].map(role => <div key={role} className="flex items-center gap-3"><Badge variant="secondary">{role === "Admin" ? "Company Admin" : "Member"}</Badge><strong className="text-lg tabular-nums">{directory.members.filter(member => member.accessRole === role).length}</strong></div>)}</div></section>
  </div>;
}
