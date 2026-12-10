"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { plannedOnDate } from "@/lib/workspace-client";
import { STATUSES, type Task } from "@/lib/preview-tasks";
import type { TaskActivity } from "@/lib/activity-types";
import { useWorkspaceData } from "./workspace-data";
import { ActivityFeed, TaskHistoryDialog } from "./task-history";
import { FormField } from "./form-field";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

function validDate(value: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
}

export function DailyReports({ initialDate, routed, onDateChange, onOpenTask }: {
  initialDate: string; routed: boolean; onDateChange: (date: string) => void; onOpenTask: (task: Task) => void;
}) {
  const { directory, tasks, remote, role, userId } = useWorkspaceData();
  const params = useSearchParams(); const router = useRouter(); const pathname = usePathname();
  const [date, setDate] = useState(validDate(params.get("date")) ? params.get("date")! : initialDate);
  const [mode, setMode] = useState(params.get("view") === "planned" ? "planned" : params.get("view") === "activity" ? "activity" : remote ? "activity" : "planned");
  const [person, setPerson] = useState(remote && role === "Member" ? userId! : params.get("user") || "all");
  const [project, setProject] = useState(params.get("project") || "all");
  const [history, setHistory] = useState<TaskActivity | null>(null);
  const timezone = directory.settings.timezone || "Asia/Manila";
  const members = directory.members.filter(member => !remote || role !== "Member" || member.id === userId);
  function update(values: { date?: string; mode?: string; person?: string; project?: string }) {
    if (values.date) { setDate(values.date); onDateChange(values.date); }
    if (values.mode) setMode(values.mode);
    if (values.person) setPerson(values.person);
    if (values.project) setProject(values.project);
    if (routed) {
      const next = new URLSearchParams(params.toString());
      next.set("date", values.date || date); next.set("view", values.mode || mode);
      const nextUser = values.person || person; const nextProject = values.project || project;
      if (nextUser === "all") next.delete("user"); else next.set("user", nextUser);
      if (nextProject === "all") next.delete("project"); else next.set("project", nextProject);
      router.replace(`${pathname}?${next}`, { scroll: false });
    }
  }
  const query: Record<string, string> = { date };
  if (person !== "all") query.userId = person;
  if (project !== "all") query.projectId = project;
  const plan = tasks.filter(task => plannedOnDate(task, date)
    && (person === "all" || task.assignee === person)
    && (project === "all" || (task.projectId || directory.projects.find(item => item.name === task.project)?.id) === project));
  const groups = [...members.map(member => ({ id: member.id, name: member.name })), ...(person === "all" ? [{ id: "", name: "Unassigned" }] : [])];
  const revision = tasks.map(task => `${task.id}:${task.version}`).join("|");
  return <div className="min-w-0 space-y-5 p-4 text-sm text-foreground sm:p-5">
    <div className="grid gap-4 sm:grid-cols-3">
      <FormField label="Report date"><Input id="report-date" type="date" required value={date} onChange={event => { if (validDate(event.target.value)) update({ date: event.target.value }); }} /></FormField>
      <FormField label={mode === "activity" ? "Changed by" : "Assigned to"}><NativeSelect aria-label="Report user" value={person} onChange={event => update({ person: event.target.value })}>
        {(!remote || role !== "Member") && <option value="all">All users</option>}
        {members.map(member => <option key={member.id} value={member.id}>{member.name}{member.active ? "" : " (inactive)"}</option>)}
      </NativeSelect></FormField>
      <FormField label="Project"><NativeSelect aria-label="Report project" value={project} onChange={event => update({ project: event.target.value })}>
        <option value="all">All projects</option>{directory.projects.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
      </NativeSelect></FormField>
    </div>
    <Tabs value={mode} onValueChange={mode => update({ mode })} className="min-w-0 gap-4">
      <TabsList aria-label="Report view" className="h-10"><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="planned">Planned tasks</TabsTrigger></TabsList>
      <TabsContent value="activity" className="min-w-0 space-y-3">
        <h2 className="text-base font-semibold">Activity on this day</h2>
        {remote && role === "Member" && <p className="text-xs text-muted-foreground">Only your own recorded activity is shown.</p>}
        {remote ? <ActivityFeed key={`${new URLSearchParams(query)}-${revision}`} kind="report" query={query} timezone={timezone} onHistory={setHistory} />
          : <div className="rounded-lg border border-border p-6 text-center"><h3 className="font-medium">History belongs to the shared workspace</h3><p className="mt-2 text-muted-foreground">Sign in to see recorded activity. Sample tasks do not have historical work records.</p></div>}
      </TabsContent>
      <TabsContent value="planned" className="min-w-0 space-y-4">
        <h2 className="text-base font-semibold">Planned tasks for this day</h2>
        {!plan.length && <div className="py-8 text-center"><h3 className="font-medium">No tasks scheduled</h3><p className="mt-2 text-muted-foreground">No scheduled tasks match these filters.</p></div>}
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">{groups.map(group => {
          const rows = plan.filter(task => task.assignee === group.id).sort((a, b) => a.time.localeCompare(b.time));
          if (!rows.length) return null;
          return <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4" key={group.id}>
            <div className="flex items-center justify-between gap-3"><h3 className="font-medium wrap-anywhere">{group.name}</h3><Badge variant="secondary">{rows.length}</Badge></div>
            <div className="flex flex-wrap gap-2">{STATUSES.map(status => <Badge key={status} variant="outline">{rows.filter(task => task.status === status).length} {status}</Badge>)}</div>
            <div className="divide-y divide-border">{rows.map(task => <Button type="button" variant="ghost" className="h-auto min-h-12 w-full justify-start px-1 py-3 text-left whitespace-normal" key={task.id} onClick={() => onOpenTask(task)}>
              <span className="min-w-0"><strong className="block font-medium wrap-anywhere">{task.title}</strong><span className="mt-1 block text-xs text-muted-foreground wrap-anywhere">{task.time || "All day"} · {task.project}</span></span>
            </Button>)}</div>
          </article>;
        })}</div>
      </TabsContent>
    </Tabs>
    {history && <TaskHistoryDialog taskId={history.taskId} title={history.title} onClose={() => setHistory(null)} />}
  </div>;
}
