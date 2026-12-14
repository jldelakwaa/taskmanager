"use client";

import { useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import type { Subtask, Task } from "@/lib/preview-tasks";
import { localId } from "@/lib/local-id";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { useTaskActions } from "./task-actions";
import { useWorkspaceData } from "./workspace-data";
import { Checkbox } from "./ui/checkbox";

export function ChecklistEditor({ items, onChange, progressOnly, disabled, wbsPrefix }: {
  items: Subtask[]; onChange: (items: Subtask[]) => void; progressOnly: boolean; disabled: boolean; wbsPrefix?: string;
}) {
  const focusId = useRef<string | null>(null);
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusId.current) return;
    region.current?.querySelector<HTMLInputElement>(`[data-subtask-id="${focusId.current}"]`)?.focus();
    focusId.current = null;
  }, [items]);
  return <section aria-label="Subtasks" className="space-y-3 rounded-lg border border-border p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Subtasks{items.length > 0 && <span className="ml-2 text-xs text-muted-foreground">{items.filter(item => item.done).length}/{items.length}</span>}</h3>
      {!progressOnly && <Button type="button" variant="success-ghost" size="icon" aria-label="Add subtask" title="Add subtask" disabled={disabled || items.length >= 50} onClick={() => { const id = localId(); focusId.current = id; onChange([...items, { id, title: "", done: false }]); }}><Plus aria-hidden="true" /></Button>}
    </div>
    <div ref={region} className="space-y-2">{items.map((item, index) => <div key={item.id} className="flex items-center gap-2">
      <Checkbox aria-label={`Complete subtask ${index + 1}: ${item.title || "Untitled"}`} checked={item.done} disabled={disabled} onChange={event => onChange(items.map(row => row.id === item.id ? { ...row, done: event.target.checked } : row))} />
      {wbsPrefix && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{wbsPrefix}.{index+1}</span>}
      {progressOnly ? <span className={`min-w-0 flex-1 py-2.5 text-sm wrap-anywhere ${item.done ? "text-muted-foreground line-through" : ""}`}>{item.title}</span> : <Input data-subtask-id={item.id} aria-label={`Subtask ${index + 1}`} required maxLength={200} value={item.title} disabled={disabled} className="min-w-0 flex-1" onChange={event => onChange(items.map(row => row.id === item.id ? { ...row, title: event.target.value } : row))} onBlur={event => { if (!event.target.value.trim()) event.target.setCustomValidity("Enter a subtask title, or remove the empty item."); }} onInput={event => event.currentTarget.setCustomValidity("")} />}
      {!progressOnly && <Button type="button" variant="destructive-ghost" size="icon" aria-label={`Remove subtask ${index + 1}`} title={`Remove subtask ${index + 1}`} disabled={disabled} onClick={() => onChange(items.filter(row => row.id !== item.id))}><X aria-hidden="true" /></Button>}
    </div>)}</div>
  </section>;
}

/** Table and Daily share compact completion controls; titles remain available in details. */
export function TaskChecklist({ task, disabled, onUpdate, wbsPrefix, alwaysVisible = false }: { task: Task; disabled: boolean; wbsPrefix?: string; alwaysVisible?: boolean; onUpdate?: (task: Task, baseTask?:Task) => Promise<boolean> }) {
  const {progress}=useTaskActions();
  const {progressPending}=useWorkspaceData();
  const items = task.subtasks ?? [];
  if (!items.length) return null;
  const list=<ul className={alwaysVisible ? "space-y-2 py-2" : "max-h-56 space-y-2 overflow-y-auto py-2"}>{items.map((item,index) => <li key={item.id}><label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed">
      <Checkbox pending={progressPending(task.id,item.id)} className="mt-0.5" checked={item.done} disabled={disabled || !onUpdate} aria-label={`Complete ${item.title}`} aria-busy={progressPending(task.id,item.id)} onChange={event=>{if(onUpdate&&!disabled)void progress(task,{subtaskId:item.id,done:event.target.checked});}} />
      {wbsPrefix && <span className="shrink-0 tabular-nums text-muted-foreground">{wbsPrefix}.{index+1}</span>}
      <span className={`min-w-0 wrap-anywhere ${item.done ? "text-muted-foreground line-through" : ""}`}>{item.title}</span>
    </label></li>)}</ul>;
  if(alwaysVisible) return <div role="group" aria-label={`Subtasks for ${task.title}`} onClick={event=>event.stopPropagation()}>{list}</div>;
  return <details className="mt-1" onClick={event => event.stopPropagation()}>
    <summary className="cursor-pointer py-0.5 text-xs text-muted-foreground">Subtasks · {items.filter(item => item.done).length}/{items.length}</summary>
    {list}
  </details>;
}
