"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { LoaderCircle, Plus, RefreshCw } from "lucide-react";
import type { Project } from "@/lib/workspace-directory";
import { taskInMonth } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { TasksTable } from "./task-views";
import { TaskDateNavigation } from "./task-date-navigation";
import { TaskTableCard } from "./task-table-card";
import { Button } from "./ui/button";

export function ProjectTasks({ project, today }: { project: Project; today: string }) {
  const { tasks, remote, saving, loadProject, projectLoaded }=useWorkspaceData();
  const actions=useTaskActions();
  const [scope,setScope]=useState<"all" | "month">("all");
  const [month,setMonth]=useState(today.slice(0,7)+"-01");
  const [error,setError]=useState("");
  const [refreshing,setRefreshing]=useState(false);
  const loaded=projectLoaded(project.id);
  const label=useId();
  useEffect(() => {
    if(loaded) return;
    let active=true;
    // The rendered snapshot has invalidated this project, even if the provider's
    // previous snapshot ref is still waiting for its effect after a refresh.
    void loadProject(project.id,true).then(ok => {if(active && !ok) setError("Could not load tasks. Retry to reconnect.");});
    return () => {active=false;};
  },[project.id,loaded,loadProject]);
  const rows=useMemo(() => tasks.filter(task => (remote ? task.projectId === project.id : task.project === project.name) && (scope === "all" || taskInMonth(task,month,today,false))),[tasks,remote,project.id,project.name,scope,month,today]);
  const periods=<div role="group" aria-label={`Task period for ${project.name}`} className="flex gap-1 rounded-lg bg-secondary p-1"><Button variant={scope === "all" ? "default" : "ghost"} aria-pressed={scope === "all"} onClick={() => setScope("all")}>All tasks</Button><Button variant={scope === "month" ? "default" : "ghost"} aria-pressed={scope === "month"} onClick={() => setScope("month")}>Month</Button></div>;
  async function reload() {
    setError("");setRefreshing(true);
    if(!await loadProject(project.id,true)) setError("Could not load tasks. Retry to reconnect.");
    setRefreshing(false);
  }
  const controls=<><Button variant="ghost" size="icon" aria-label={`Refresh tasks for ${project.name}`} title={`Refresh tasks for ${project.name}`} disabled={saving || refreshing || !loaded} onClick={() => void reload()}><RefreshCw aria-hidden="true" className={refreshing ? "motion-safe:animate-spin" : ""} /></Button><Button disabled={saving} aria-label={`Add task to ${project.name}`} title={`Add task to ${project.name}`} onClick={() => actions.create({project:remote ? project.id : project.name,date:scope === "month" && month.slice(0,7)!==today.slice(0,7) ? month : today})}><Plus aria-hidden="true" />Task</Button></>;
  return <section aria-labelledby={label} aria-busy={!loaded || refreshing} className="min-w-0 space-y-3 p-3 sm:p-4">
    <h3 id={label} className="sr-only">Tasks for {project.name}</h3>
    {scope === "month" ? <TaskDateNavigation leading={periods} actions={controls} value={month} today={today} label={`Task month for ${project.name}`} previousLabel={`Previous task month for ${project.name}`} nextLabel={`Next task month for ${project.name}`} onChange={setMonth} /> : <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">{periods}<div className="ml-auto flex items-center gap-1">{controls}</div></div>}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"><span>{error}</span><Button variant="outline" disabled={saving || refreshing} onClick={() => void reload()}>Retry</Button></div>}
    {!loaded && !error ? <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />Loading project tasks…</div> : loaded && <TaskTableCard label={`Project task list for ${project.name}`}><TasksTable tasks={rows} today={today} onEdit={actions.open} onUpdate={actions.update} label={`Tasks table for ${project.name}`} scrollClassName="max-h-[min(60dvh,36rem)] overflow-auto" emptyLabel={scope === "all" ? "No tasks yet" : "No tasks this month"} /></TaskTableCard>}
  </section>;
}
