"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { LoaderCircle, Plus, RefreshCw, Search, X } from "lucide-react";
import type { Project } from "@/lib/workspace-directory";
import { taskInMonth, type TaskSort } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { TasksTable } from "./task-views";
import { TaskDateNavigation } from "./task-date-navigation";
import { TaskTableCard } from "./task-table-card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { STATUSES } from "@/lib/preview-tasks";

export function ProjectTasks({ project, today }: { project: Project; today: string }) {
  const { tasks, remote, saving, loadProject, projectLoaded }=useWorkspaceData();
  const actions=useTaskActions();
  const [scope,setScope]=useState<"all" | "month">("all");
  const [month,setMonth]=useState(today.slice(0,7)+"-01");
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("all");
  const [order,setOrder]=useState<TaskSort>(null);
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
  const projectRows=useMemo(() => tasks.filter(task => (remote ? task.projectId === project.id : task.project === project.name) && (scope === "all" || taskInMonth(task,month,today,false))),[tasks,remote,project.id,project.name,scope,month,today]);
  const rows=useMemo(() => projectRows.filter(task => (status === "all" || task.status === status) && task.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),[projectRows,status,query]);
  const filtered=!!query.trim() || status !== "all";
  const sortValue=order ? `${order.key}-${order.descending ? "desc" : "asc"}` : "default";
  function changeSort(value: string) {
    if(value === "default") {setOrder(null);return;}
    const [key,direction]=value.split("-");
    setOrder({key:key as NonNullable<TaskSort>["key"],descending:direction === "desc"});
  }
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
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-48"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input aria-label={`Search tasks in ${project.name}`} placeholder="Search tasks…" value={query} onChange={event=>setQuery(event.target.value)} className="bg-card pl-9 pr-10" />{query && <Button variant="ghost" size="icon" className="absolute right-0.5 top-0.5" aria-label="Clear task search" title="Clear task search" onClick={()=>setQuery("")}><X aria-hidden="true" /></Button>}</div>
      <div className="min-w-0 flex-1 basis-32 sm:max-w-44"><Select value={status} onValueChange={setStatus}><SelectTrigger aria-label={`Filter task status for ${project.name}`} className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{STATUSES.map(value=><SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
      <div className="min-w-0 flex-1 basis-36 sm:max-w-52"><Select value={sortValue} onValueChange={changeSort}><SelectTrigger aria-label={`Sort tasks for ${project.name}`} className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">Default order</SelectItem><SelectItem value="schedule-asc">Schedule: earliest</SelectItem><SelectItem value="schedule-desc">Schedule: latest</SelectItem><SelectItem value="priority-asc">Priority: high to low</SelectItem><SelectItem value="priority-desc">Priority: low to high</SelectItem><SelectItem value="title-asc">Task name: A–Z</SelectItem><SelectItem value="title-desc">Task name: Z–A</SelectItem></SelectContent></Select></div>
      {loaded && <span role="status" className="text-xs text-muted-foreground">{filtered ? `${rows.length} of ${projectRows.length}` : rows.length} {rows.length === 1 ? "task" : "tasks"}</span>}
      {filtered && <Button variant="ghost" onClick={()=>{setQuery("");setStatus("all");}}>Clear filters</Button>}
    </div>
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"><span>{error}</span><Button variant="outline" disabled={saving || refreshing} onClick={() => void reload()}>Retry</Button></div>}
    {!loaded && !error ? <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />Loading project tasks…</div> : loaded && <TaskTableCard label={`Project task list for ${project.name}`}><TasksTable projectContext order={order} onOrder={setOrder} tasks={rows} today={today} onEdit={actions.open} onUpdate={actions.update} label={`Tasks table for ${project.name}`} scrollClassName="max-h-[min(60dvh,36rem)] overflow-auto" emptyLabel={filtered ? "No matching tasks" : scope === "all" ? "No tasks yet" : "No tasks this month"} /></TaskTableCard>}
  </section>;
}
