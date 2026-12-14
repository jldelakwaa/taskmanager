"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Task } from "@/lib/preview-tasks";
import { sortProjectTasks, groupTasksByPhase, ganttDate, ganttDay, ganttRange, projectGanttRange } from "@/lib/workspace-client";
import { taskColor } from "@/lib/task-colors";
import { cn } from "@/lib/utils";
import { TaskStatus } from "./task-views";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function ProjectGantt({tasks,today,wbsNumbers,onEdit,label,emptyLabel,groupByPhase=false}:{tasks:Task[];today:string;wbsNumbers:Record<string,string>;onEdit:(task:Task)=>void;label:string;emptyLabel:string;groupByPhase?:boolean}) {
  const [zoom,setZoom]=useState("fit");
  const container=useRef<HTMLElement>(null);
  const [availableWidth,setAvailableWidth]=useState(920);
  useEffect(()=>{
    if(!container.current) return;
    const observer=new ResizeObserver(entries=>setAvailableWidth(entries[0].contentRect.width));
    observer.observe(container.current);return ()=>observer.disconnect();
  },[]);
  const marker=useRef<HTMLSpanElement>(null);
  const rows=useMemo(()=>{const sorted=sortProjectTasks(tasks,wbsNumbers);return groupByPhase ? groupTasksByPhase(sorted) : sorted;},[tasks,wbsNumbers,groupByPhase]);
  const range=useMemo(()=>projectGanttRange(tasks,today),[tasks,today]);
  const width=zoom === "fit" ? Math.max(520,availableWidth-200) : Math.max(720,Math.min(16000,range.days * (zoom === "days" ? 32 : zoom === "weeks" ? 8 : 2.5)));
  const step=Math.max(1,Math.ceil(range.days/(width/110)));
  const ticks=Array.from({length:Math.ceil(range.days/step)},(_,index)=>range.start+index*step);
  const format=(day:number)=>new Intl.DateTimeFormat("en-PH",{timeZone:"UTC",...(range.days>120 ? {month:"short",year:"numeric"} as const : {month:"short",day:"numeric"} as const)}).format(new Date(ganttDate(day)+"T00:00:00Z"));
  const position=(day:number)=>(day-range.start)/range.days*100;
  const todayDay=ganttDay(today)!;
  const hasToday=todayDay>=range.start&&todayDay<=range.end;
  return <section ref={container} aria-label={label} className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><div role="group" aria-label="Gantt zoom" className="flex flex-wrap gap-1">{["fit","days","weeks","months"].map(value=><Button key={value} variant={zoom===value ? "secondary" : "ghost"} aria-pressed={zoom===value} onClick={()=>setZoom(value)}>{value === "fit" ? "Fit" : value[0].toUpperCase()+value.slice(1)}</Button>)}</div><Button variant="outline" disabled={!hasToday} onClick={()=>marker.current?.scrollIntoView({block:"nearest",inline:"center",behavior:"smooth"})}>Today</Button></div>
    {!tasks.length ? <div className="rounded-xl border border-border bg-card p-8 text-center"><h3 className="text-sm font-medium">{emptyLabel}</h3></div> : <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      <Table className="min-w-full" style={{width:width+200}} containerProps={{role:"region","aria-label":"Project Gantt timeline",tabIndex:0,className:"max-h-[min(60dvh,36rem)] overflow-auto"}}>
        <colgroup><col style={{width:200}} /><col style={{width}} /></colgroup>
        <TableHeader className="sticky top-0 z-20"><TableRow><TableHead className="sticky left-0 z-30 bg-shell-header px-3">Task name</TableHead><TableHead className="relative h-12 p-0"><div className="relative h-12" style={{width}}>{ticks.map(day=><span key={day} style={{left:`${position(day)}%`}} className="absolute top-4 border-l border-shell-header-foreground/20 pl-2 text-xs">{format(day)}</span>)}{hasToday && <span ref={marker} style={{left:`${position(todayDay)}%`}} className="absolute bottom-0 h-2 border-l-2 border-destructive" aria-label={`Today: ${today}`} />}</div></TableHead></TableRow></TableHeader>
        <TableBody>{rows.map(task=>{const span=ganttRange(task),color=taskColor(task);return <TableRow key={task.id}><TableCell className="sticky left-0 z-10 whitespace-normal bg-card px-3 py-2"><Button variant="link" className="h-auto min-h-9 max-w-full justify-start px-0 text-left whitespace-normal text-foreground wrap-anywhere" onClick={()=>onEdit(task)}><span className="mr-2 text-xs tabular-nums text-muted-foreground">{wbsNumbers[task.id]}</span><span>{task.title}</span></Button>{task.phase && <div className="text-xs text-muted-foreground">{task.phase}</div>}<div><TaskStatus status={task.status} /></div></TableCell><TableCell className="relative p-0"><div className="relative min-h-20" style={{width}}>{ticks.map(day=><span key={day} aria-hidden="true" style={{left:`${position(day)}%`}} className="pointer-events-none absolute inset-y-0 border-l border-border" />)}{hasToday && <span aria-hidden="true" style={{left:`${position(todayDay)}%`}} className="pointer-events-none absolute inset-y-0 border-l border-destructive/60" />}{span ? <Button variant="ghost" aria-label={`Open ${task.title}: ${ganttDate(span.start)} to ${ganttDate(span.end)}`} title={`${task.title} · ${ganttDate(span.start)} – ${ganttDate(span.end)}${span.startOnly ? " · No end date" : span.endOnly ? " · No start date" : ""}`} className={cn("absolute top-5 h-9 min-w-1 justify-start overflow-hidden rounded-md border border-l-4 px-0 text-xs hover:brightness-95",color.classes)} style={{...color.style,left:`${position(span.start)}%`,width:`${(span.end-span.start+1)/range.days*100}%`}} onClick={()=>onEdit(task)}><span className="truncate px-2">{task.title}</span></Button> : <span className="absolute left-3 top-7 text-xs text-muted-foreground">Unscheduled</span>}</div></TableCell></TableRow>;})}</TableBody>
      </Table>
    </div>}
  </section>;
}
