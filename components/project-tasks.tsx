"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { LoaderCircle, Plus, RefreshCw, Search, X, Table2, ChartGantt, Download } from "lucide-react";
import type { Project } from "@/lib/workspace-directory";
import { projectProgress, type TaskSort } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { TasksTable } from "./task-views";
import dynamic from "next/dynamic";
import { TaskTableCard } from "./task-table-card";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { STATUSES } from "@/lib/preview-tasks";

const ProjectGantt=dynamic(()=>import("./project-gantt").then(module=>module.ProjectGantt),{loading:()=> <div role="status" className="p-6 text-sm text-muted-foreground">Loading Gantt…</div>});

export function ProjectTasks({ project, today }: { project: Project; today: string }) {
  const { directory,tasks, remote, saving, loadProject, projectLoaded }=useWorkspaceData();
  const actions=useTaskActions();
  const [view,setView]=useState<"table" | "gantt">("table");
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("all");
  const [order,setOrder]=useState<TaskSort>(null);
  const [phase,setPhase]=useState("all");
  const [exportError,setExportError]=useState("");
  const [exporting,setExporting]=useState(false);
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
  const projectRows=useMemo(() => tasks.filter(task => (remote ? task.projectId === project.id : task.project === project.name)),[tasks,remote,project.id,project.name]);
  const progress=projectProgress(projectRows,today);
  const phases=[...new Set(projectRows.map(task=>task.phase).filter((value):value is string=>!!value))].sort();
  const effectiveOrder=order || (project.construction ? {key:"wbs" as const,descending:false} : null);
  const rows=useMemo(() => projectRows.filter(task => (!project.construction || phase === "all" || (task.phase || "__none") === phase) && (status === "all" || task.status === status) && `${task.wbs || ""} ${task.title}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())),[projectRows,status,query,phase,project.construction]);
  const filtered=!!query.trim() || status !== "all" || (!!project.construction && phase !== "all");
  const sortValue=order ? `${order.key}-${order.descending ? "desc" : "asc"}` : "default";
  function changeSort(value: string) {
    if(value === "default") {setOrder(null);return;}
    const [key,direction]=value.split("-");
    setOrder({key:key as NonNullable<TaskSort>["key"],descending:direction === "desc"});
  }
  const views=<div role="group" aria-label={`Task view for ${project.name}`} className="flex gap-1 rounded-lg bg-secondary p-1"><Button variant={view === "table" ? "default" : "ghost"} aria-pressed={view === "table"} onClick={()=>setView("table")}><Table2 aria-hidden="true" />Table</Button><Button variant={view === "gantt" ? "default" : "ghost"} aria-pressed={view === "gantt"} onClick={()=>setView("gantt")}><ChartGantt aria-hidden="true" />Gantt</Button></div>;
  async function reload() {
    setError("");setRefreshing(true);
    if(!await loadProject(project.id,true)) setError("Could not load tasks. Retry to reconnect.");
    setRefreshing(false);
  }
  async function exportPdf() {
    setExporting(true);setExportError("");
    try {const {buildProjectPdf}=await import("@/lib/project-pdf");const doc=await buildProjectPdf(directory.settings.name,project,projectRows,directory.members,today,directory.settings.timezone || "Asia/Manila");doc.save(`${project.name.replace(/[^a-z0-9 _-]/gi,"").trim().slice(0,70) || "project"}-plan.pdf`);} catch {setExportError("Could not export the project PDF. Please try again.");} finally {setExporting(false);}
  }
  const controls=<><Button variant="ghost" size="icon" aria-label={`Download PDF for ${project.name}`} title={`Download PDF for ${project.name}`} pending={exporting} disabled={!loaded || refreshing || exporting || saving} onClick={()=>void exportPdf()}><Download aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label={`Refresh tasks for ${project.name}`} title={`Refresh tasks for ${project.name}`} disabled={saving || refreshing || !loaded} onClick={() => void reload()}><RefreshCw aria-hidden="true" className={refreshing ? "motion-safe:animate-spin" : ""} /></Button><Button disabled={saving} aria-label={`Add task to ${project.name}`} title={`Add task to ${project.name}`} onClick={() => actions.create({project:remote ? project.id : project.name,date:today})}><Plus aria-hidden="true" />Task</Button></>;
  return <section aria-labelledby={label} aria-busy={!loaded || refreshing} className="min-w-0 space-y-3 p-3 sm:p-4">
    <h3 id={label} className="sr-only">Tasks for {project.name}</h3>
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">{views}<div className="ml-auto flex items-center gap-1">{controls}</div></div>
    {(project.managerId || project.clientName || project.siteAddress || project.startDate || project.targetDate) && <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">{[["Manager",directory.members.find(member=>member.id===project.managerId)?.name],["Client",project.clientName],["Site",project.siteAddress],["Project dates",project.startDate || project.targetDate ? `${project.startDate || "Not set"} – ${project.targetDate || "Not set"}` : ""]].filter(([,value])=>value).map(([name,value])=><div key={name}><dt className="font-medium text-foreground">{name}</dt><dd className="wrap-anywhere">{value}</dd></div>)}</dl>}
    {loaded && <div aria-label="Project progress" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Tasks: {progress.done}/{progress.total} complete ({progress.percent}%)</span>{progress.checklistTotal>0 && <span>Checklist: {progress.checklistDone}/{progress.checklistTotal}</span>}{progress.overdue>0 && <span className="text-destructive">Overdue: {progress.overdue}</span>}</div>}
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-48"><Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input aria-label={`Search tasks in ${project.name}`} placeholder="Search tasks…" value={query} onChange={event=>setQuery(event.target.value)} className="bg-card pl-9 pr-10" />{query && <Button variant="ghost" size="icon" className="absolute right-0.5 top-0.5" aria-label="Clear task search" title="Clear task search" onClick={()=>setQuery("")}><X aria-hidden="true" /></Button>}</div>
      <div className="min-w-0 flex-1 basis-32 sm:max-w-44"><Select value={status} onValueChange={setStatus}><SelectTrigger aria-label={`Filter task status for ${project.name}`} className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem>{STATUSES.map(value=><SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>
      <div className="min-w-0 flex-1 basis-36 sm:max-w-52"><Select value={sortValue} onValueChange={changeSort}><SelectTrigger aria-label={`Sort tasks for ${project.name}`} className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="default">{project.construction ? "WBS order" : "Default order"}</SelectItem>{project.construction && <SelectItem value="wbs-desc">WBS: descending</SelectItem>}<SelectItem value="schedule-asc">Schedule: earliest</SelectItem><SelectItem value="schedule-desc">Schedule: latest</SelectItem><SelectItem value="priority-asc">Priority: high to low</SelectItem><SelectItem value="priority-desc">Priority: low to high</SelectItem><SelectItem value="title-asc">Task name: A–Z</SelectItem><SelectItem value="title-desc">Task name: Z–A</SelectItem></SelectContent></Select></div>
      {project.construction && phases.length>0 && <div className="min-w-0 flex-1 basis-32 sm:max-w-44"><Select value={phase} onValueChange={setPhase}><SelectTrigger aria-label={`Filter phase for ${project.name}`} className="bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All phases</SelectItem><SelectItem value="__none">No phase</SelectItem>{phases.map(value=><SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></div>}
      {loaded && <span role="status" className="text-xs text-muted-foreground">{filtered ? `${rows.length} of ${projectRows.length}` : rows.length} {rows.length === 1 ? "task" : "tasks"}</span>}
      {filtered && <Button variant="ghost" onClick={()=>{setQuery("");setStatus("all");setPhase("all");}}>Clear filters</Button>}
    </div>
    {exportError && <p role="alert" className="text-sm text-destructive">{exportError}</p>}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"><span>{error}</span><Button variant="outline" disabled={saving || refreshing} onClick={() => void reload()}>Retry</Button></div>}
    {!loaded && !error ? <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />Loading project tasks…</div> : loaded && (view === "gantt" ? <ProjectGantt groupByPhase={project.construction} tasks={rows} today={today} order={effectiveOrder} onEdit={actions.open} label={`Gantt for ${project.name}`} emptyLabel={filtered ? "No matching tasks" : "No tasks yet"} /> : <TaskTableCard label={`Project task list for ${project.name}`}><TasksTable projectContext groupByPhase={project.construction} order={effectiveOrder} onOrder={setOrder} tasks={rows} today={today} onEdit={actions.open} onUpdate={actions.update} label={`Tasks table for ${project.name}`} scrollClassName="max-h-[min(60dvh,36rem)] overflow-auto" emptyLabel={filtered ? "No matching tasks" : "No tasks yet"} /></TaskTableCard>)}
  </section>;
}
