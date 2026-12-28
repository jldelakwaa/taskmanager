"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useUrlQuery, replaceUrlQuery } from "./use-url-query";
import { TaskDateNavigation } from "./task-date-navigation";
import { plannedOnDate, workspaceToday } from "@/lib/workspace-client";
import { type Task } from "@/lib/preview-tasks";
import type { TaskActivity } from "@/lib/activity-types";
import { useWorkspaceData } from "./workspace-data";
import { ActivityFeed, TaskHistoryDialog } from "./task-history";
import { Button } from "./ui/button";
import { SearchPicker } from "./ui/search-picker";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Download, RefreshCw, Users, FolderClosed, X } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { TaskStatus } from "./task-views";
import { ContentLoading } from "./loading-state";

function validDate(value: string | null): value is string {
  return Boolean(value && /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
}

export function DailyReports({ initialDate, routed, onDateChange, onOpenTask }: {
  initialDate: string; routed: boolean; onDateChange: (date: string) => void; onOpenTask: (task: Task) => void;
}) {
  const { directory, tasks, remote, role, userId, refresh, refreshing, saving, summaryFor } = useWorkspaceData();
  const params = useUrlQuery(), pathname = usePathname();
  const [local, setLocal] = useState({date:initialDate,mode:remote ? "activity" : "planned",person:"all",project:"all"});
  const date = routed && validDate(params.get("date")) ? params.get("date")! : local.date;
  const mode = routed ? params.get("view") === "planned" ? "planned" : params.get("view") === "activity" ? "activity" : remote ? "activity" : "planned" : local.mode;
  const person = remote && role === "Member" ? userId! : routed ? params.get("user") || "all" : local.person;
  const project = routed ? params.get("project") || "all" : local.project;
  const [history, setHistory] = useState<TaskActivity | null>(null);
  const exportScope=[date,person,project,mode,directory.settings.companyId,role,userId].join(":");
  const [exportState,setExportState]=useState({scope:"",pending:false,error:""});
  const exporting=exportState.scope===exportScope && exportState.pending, exportError=exportState.scope===exportScope ? exportState.error : "";
  const [actionsHost,setActionsHost]=useState<HTMLDivElement | null>(null);
  const scheduleController=useRef<AbortController | null>(null);
  useEffect(()=>{onDateChange(date);},[date,onDateChange]);
  useEffect(()=>()=>scheduleController.current?.abort(),[exportScope]);
  const timezone = directory.settings.timezone || "Asia/Manila", today = workspaceToday(timezone);
  const members = directory.members.filter(member => !remote || role !== "Member" || member.id === userId);
  function update(values: Partial<typeof local>) {
    setLocal(current=>({...current,...values}));
    if (values.date) onDateChange(values.date);
    if (routed) {
      const next = new URLSearchParams(params.toString());
      next.set("date",values.date || date); next.set("view",values.mode || mode);
      const user = values.person || person, projectId = values.project || project;
      if(user === "all") next.delete("user");else next.set("user",user);
      if(projectId === "all") next.delete("project");else next.set("project",projectId);
      replaceUrlQuery(pathname,next);
    }
  }
  const query: Record<string,string> = {date};if(person !== "all") query.userId=person;if(project !== "all") query.projectId=project;
  const plan = tasks.filter(task=>plannedOnDate(task,date)&&(person === "all" || task.assignee===person)&&(project === "all" || (task.projectId || directory.projects.find(item=>item.name===task.project)?.id)===project)).sort((a,b)=>a.time.localeCompare(b.time)||a.title.localeCompare(b.title));
  const groups = [...new Set(plan.map(task=>task.assignee))].map(id=>({name:directory.members.find(member=>member.id===id)?.name || (id ? "Former member" : "Unassigned"),tasks:plan.filter(task=>task.assignee===id)}));
  const loaded = !remote || !!summaryFor(date.slice(0,7));
  const revision = tasks.map(task=>`${task.id}:${task.version}`).join("|");
  const metadata = {company:directory.settings.name,date,timezone,user:person === "all" ? "All users" : members.find(member=>member.id===person)?.name || "Former member",project:project === "all" ? "All projects" : directory.projects.find(item=>item.id===project)?.name || "Former project"};
  async function exportSchedule() {
    const controller=new AbortController();scheduleController.current=controller;
    setExportState({scope:exportScope,pending:true,error:""});
    try {const {buildReportPdf}=await import("@/lib/report-pdf");const doc=await buildReportPdf({...metadata,groups});if(!controller.signal.aborted)doc.save(`schedule-report-${date}.pdf`);}catch{if(!controller.signal.aborted)setExportState({scope:exportScope,pending:false,error:"Could not export the report. Please try again."});}finally{setExportState(current=>current.scope===exportScope ? {...current,pending:false} : current);}
  }
  const controls=<>
    <TabsList aria-label="Report view" variant="brand" className="w-full sm:w-auto"><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="planned">Scheduled tasks</TabsTrigger></TabsList>
    {(!remote || role !== "Member") && <div className="w-40 max-w-full"><SearchPicker name="reportUser" title={mode === "activity" ? "Changed by" : "Assigned to"} searchLabel="Search users" aria-label="Report user" closeLabel="Close user filter" noneLabel="All users" variant="outline" value={person === "all" ? "" : person} onValueChange={value=>update({person:value || "all"})} icon={<Users aria-hidden="true" />} options={members.map(member=>({value:member.id,label:`${member.name}${member.active ? "" : " (inactive)"}`}))} /></div>}
    <div className="w-40 max-w-full"><SearchPicker name="reportProject" title="Filter report by project" searchLabel="Search projects" aria-label="Report project" closeLabel="Close project filter" noneLabel="All projects" variant="outline" value={project === "all" ? "" : project} onValueChange={value=>update({project:value || "all"})} icon={<FolderClosed aria-hidden="true" />} options={directory.projects.map(item=>({value:item.id,label:item.name}))} /></div>
    {(project!=="all" || person!=="all" && (!remote || role!=="Member")) && <Button variant="ghost" size="icon" aria-label="Clear report filters" title="Clear report filters" onClick={()=>update({person:remote&&role==="Member" ? userId! : "all",project:"all"})}><X aria-hidden="true" /></Button>}
  </>;
  return <div className="min-w-0 space-y-4 p-3 text-sm text-foreground sm:p-4">
    <TaskDateNavigation unit="date" value={date} today={today} label="Report date" previousLabel="Previous report day" nextLabel="Next report day" onChange={date=>{if(validDate(date))update({date});}} />
    <Tabs value={mode} onValueChange={mode=>update({mode})} className="min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex min-w-0 flex-wrap items-center gap-2">{controls}</div><div ref={setActionsHost} className="ml-auto flex gap-1">{mode === "planned" && <><Button variant="ghost" size="icon" aria-label="Download report PDF" title="Download report PDF" pending={exporting} disabled={exporting||refreshing||!loaded||!plan.length} onClick={()=>void exportSchedule()}><Download aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label="Refresh report" title="Refresh report" disabled={saving||refreshing||exporting} onClick={()=>void refresh()}><RefreshCw aria-hidden="true" className={refreshing ? "motion-safe:animate-spin" : ""} /></Button></>}</div></div>
      <TabsContent value="activity" className="min-w-0 space-y-3">
        <h2 className="sr-only">Activity on this day</h2>
        {remote ? <ActivityFeed key={`${directory.settings.companyId}-${role}-${userId}-${new URLSearchParams(query)}-${revision}`} kind="report" query={query} timezone={timezone} onHistory={setHistory} actionsHost={actionsHost} report={metadata} /> : <p className="py-6 text-center text-muted-foreground">Sign in to see recorded activity.</p>}
      </TabsContent>
      <TabsContent value="planned" className="min-w-0 space-y-4">
        <p className="text-xs text-muted-foreground">Current task records for this date.</p>
        {exportError && <p role="alert" className="text-destructive">{exportError}</p>}
        {!loaded ? <ContentLoading label="Loading scheduled tasks…" /> : !plan.length ? <div className="py-8 text-center"><h3 className="font-medium">No tasks scheduled</h3></div> : <div className="overflow-hidden rounded-xl border border-border"><Table containerProps={{role:"region","aria-label":"Scheduled report table",tabIndex:0}} className="min-w-[580px]"><TableHeader><TableRow><TableHead>Task / Project</TableHead><TableHead>Assigned to</TableHead><TableHead>Status</TableHead><TableHead>Time</TableHead></TableRow></TableHeader><TableBody>{plan.map(task=><TableRow key={task.id}><TableCell className="max-w-96 whitespace-normal"><Button variant="link" className="h-auto justify-start px-0 text-left whitespace-normal" onClick={()=>onOpenTask(task)}>{task.title}</Button>{task.project && <p className="text-xs text-muted-foreground">{task.project}</p>}</TableCell><TableCell>{directory.members.find(member=>member.id===task.assignee)?.name || "Unassigned"}</TableCell><TableCell><TaskStatus status={task.status} /></TableCell><TableCell className="whitespace-nowrap text-xs">{task.time || "All day"}</TableCell></TableRow>)}</TableBody></Table><p className="px-3 py-2 text-xs text-muted-foreground sm:hidden">Scroll sideways for report details.</p></div>}
      </TabsContent>
    </Tabs>
    {history && <TaskHistoryDialog taskId={history.taskId} title={history.title} onClose={()=>setHistory(null)} />}
  </div>;
}
