"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { plannedOnDate } from "@/lib/workspace-client";
import { STATUSES, statusClass, type Task } from "@/lib/preview-tasks";
import type { TaskActivity } from "@/lib/activity-types";
import { useWorkspaceData } from "./workspace-data";
import { ActivityFeed, TaskHistoryDialog } from "./task-history";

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
  return <div className="daily-report">
    <div className="report-controls">
      <label htmlFor="report-date">Report date<input id="report-date" type="date" required value={date} onChange={event => { if (validDate(event.target.value)) update({ date: event.target.value }); }} /></label>
      <label>{mode === "activity" ? "Changed by" : "Assigned to"}<select aria-label="Report user" value={person} onChange={event => update({ person: event.target.value })}>
        {(!remote || role !== "Member") && <option value="all">All users</option>}
        {members.map(member => <option key={member.id} value={member.id}>{member.name}{member.active ? "" : " (inactive)"}</option>)}
      </select></label>
      <label>Project<select aria-label="Report project" value={project} onChange={event => update({ project: event.target.value })}>
        <option value="all">All projects</option>{directory.projects.map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
      </select></label>
    </div>
    <div className="view-tabs report-view-tabs" role="group" aria-label="Report view">
      <button type="button" className={mode === "activity" ? "active" : ""} aria-pressed={mode === "activity"} onClick={() => update({ mode: "activity" })}>Activity</button>
      <button type="button" className={mode === "planned" ? "active" : ""} aria-pressed={mode === "planned"} onClick={() => update({ mode: "planned" })}>Planned tasks</button>
    </div>
    {mode === "activity" ? <>
      <h3>Activity on this day</h3>
      <p className="workspace-inline-note">Activity is attributed to the person who made the change. Titles, status, and project assignment come from the recorded event; names use the current directory. Reassignment does not rewrite past activity.</p>
      {remote && role === "Member" && <p className="workspace-form-note">Only your own recorded activity is shown.</p>}
      {remote ? <ActivityFeed key={`${new URLSearchParams(query)}-${revision}`} kind="report" query={query} timezone={timezone} onHistory={setHistory} />
        : <div className="workspace-empty"><h3>History belongs to the shared workspace</h3><p>Sign in to see recorded activity. Sample tasks do not have historical work records.</p></div>}
    </> : <>
      <h3>Planned tasks for this day</h3><p className="workspace-inline-note">Tasks scheduled on this date, including work continuing overnight. These show their current status and assignee; they are not a historical snapshot.</p>
      {!plan.length && <div className="workspace-empty"><h3>No tasks scheduled</h3><p>No scheduled tasks match these filters.</p></div>}
      <div className="report-grid">{groups.map(group => {
        const rows = plan.filter(task => task.assignee === group.id).sort((a, b) => a.time.localeCompare(b.time));
        if (!rows.length) return null;
        return <article className="person-report" key={group.id}><header><h3>{group.name}</h3><span className="section-count">{rows.length}</span></header>
          <div className="report-statuses">{STATUSES.map(status => <span key={status} className={statusClass(status)}><i />{rows.filter(task => task.status === status).length} {status}</span>)}</div>
          {rows.map(task => <button type="button" className="report-task" key={task.id} onClick={() => onOpenTask(task)}><span><strong>{task.title}</strong><small>{task.time || "All day"} · {task.project}</small></span></button>)}
        </article>;
      })}</div>
    </>}
    {history && <TaskHistoryDialog taskId={history.taskId} title={history.title} onClose={() => setHistory(null)} />}
  </div>;
}
