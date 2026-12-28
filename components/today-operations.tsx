"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw, Truck, Users, Car, UserCheck } from "lucide-react";
import { workspaceRequest } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";

type Operations = {
  workers: number; drivers: number; vehicles: number; pending: number;
  clock: string; timezone: string; today: string;
  jobs: {id:string; title:string; time:string|null; client:string|null; status:string; assignee:string|null}[];
};

export function TodayOperations() {
  const {directory,loadTask,remote,tasks}=useWorkspaceData();
  const actions=useTaskActions();
  const [data,setData]=useState<Operations>();
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0);
  const [opening,setOpening]=useState("");
  const company=directory.settings.companyId;
  const versions=tasks.map(t=>t.id+"."+t.version).join(",");
  useEffect(()=>{
    if(!remote) return;
    const controller=new AbortController();
    let loading=false;
    async function refresh(){
      if(loading || document.hidden) return;
      loading=true;
      try {
        const next=await workspaceRequest<Operations>("/operations","GET",undefined,controller.signal,company);
        if(!controller.signal.aborted){setData(next);setError("");}
      } catch {
        if(!controller.signal.aborted)setError("Could not refresh today’s schedule.");
      } finally { loading=false; }
    }
    void refresh();
    const timer=setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{controller.abort();clearInterval(timer);document.removeEventListener("visibilitychange",refresh);};
  },[remote,company,revision,versions]);
  if(!remote) return null;
  return <section className="min-w-0 rounded-xl border bg-card p-4 text-card-foreground" aria-label="Daily operations">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Today’s schedule {data && <Badge variant="secondary">{data.jobs.length}</Badge>}</h2>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {data && <span>{data.today} · {data.clock} · {data.timezone}</span>}
        <Button variant="ghost" size="icon" title="Refresh schedule" aria-label="Refresh schedule" onClick={()=>setRevision(v=>v+1)}><RefreshCw aria-hidden /></Button>
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data && !error && <Skeleton className="h-28"/>}
    {data && <>
      <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {([
          ["Workers available",data.workers,Users],["Drivers available",data.drivers,Car],
          ["Vehicles available",data.vehicles,Truck],["Pending approvals",data.pending,UserCheck],
        ] as const).map(([label,value,Icon],i)=>
          <Link prefetch={false} href={i===3?"/admin/users?tab=access":"/admin/availability"} key={label}
            className="rounded-lg bg-secondary/70 p-3 text-sm hover:bg-secondary focus-visible:ring-2">
            <span className="flex items-center gap-2"><Icon aria-hidden className="size-4 text-primary"/><strong className="text-lg">{value}</strong><ArrowUpRight className="ml-auto size-4" aria-hidden /></span>
            {label}
          </Link>)}
      </div>
      <div className="mt-3 max-h-72 divide-y overflow-y-auto">
        {data.jobs.map(job=><Button key={job.id} variant="ghost" disabled={!!opening}
          className="h-auto w-full justify-start gap-3 px-1 py-3 text-left whitespace-normal"
          onClick={async()=>{
            setOpening(job.id);
            try {
              const task=await loadTask(job.id);
              if(!task) throw new Error();
              actions.open(task);
            }catch{ setError("Could not open this task. Refresh the schedule."); }
            finally{ setOpening(""); }
          }}>
          <span className="w-12 shrink-0 text-xs tabular-nums">{job.time || "All day"}</span>
          <span className="min-w-0 flex-1 wrap-anywhere">{job.title}
            <span className="block text-xs text-muted-foreground">{[job.client,job.assignee || "Unassigned"].filter(Boolean).join(" · ")}</span>
          </span>
          <Badge variant={job.status==="Done"?"done":"secondary"}>{job.status}</Badge>
        </Button>)}
        {!data.jobs.length && <p className="py-3 text-sm text-muted-foreground">No jobs scheduled today.</p>}
      </div>
    </>}
  </section>;
}
