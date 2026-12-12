"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Plus } from "lucide-react";
import { plannedOnDate, sortTaskRows, type TaskSort } from "@/lib/workspace-client";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { TasksTable } from "./task-views";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function TaskDaily({ tasks, today, date, onDate, onEdit, onUpdate, onNew }: {
  tasks: Task[]; today: string; date: string; onDate: (date: string) => void; onEdit: (task: Task) => void;
  onUpdate: (task: Task) => Promise<boolean>; onNew: (date: string, assignee: string) => void;
}) {
  const { directory, role, remote, saving } = useWorkspaceData();
  const [orders, setOrders] = useState<Record<string, TaskSort>>({});
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const canManage = !remote || role === "Admin";
  const groups = useMemo(() => {
    const selected = tasks.filter(task => plannedOnDate(task, date));
    return [...new Set(selected.map(task => task.assignee))].map(id => ({ id, name: directory.members.find(member => member.id === id)?.name || "Unassigned", tasks: selected.filter(task => task.assignee === id) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks, date, directory.members]);
  const shift = (delta: number) => { const next = new Date(date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + delta); onDate(next.toISOString().slice(0, 10)); };
  async function exportPdf(id?: string) {
    setExporting(true); setError("");
    try {
      const { buildDailyPdf } = await import("@/lib/daily-pdf");
      const selected = groups.filter(group => id === undefined || group.id === id).map(group => ({ name: group.name, tasks: sortTaskRows(group.tasks, orders[group.id] || null) }));
      if (!selected.length) throw new Error("No tasks to export for this date.");
      const pdf = await buildDailyPdf(directory.settings.name, date, directory.settings.timezone || "Asia/Manila", selected);
      pdf.save(`daily-${date}-${id === undefined ? "all" : "assignee"}.pdf`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to export. Try again."); }
    finally { setExporting(false); }
  }
  return <div className="space-y-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Daily navigation">
      <Button variant="ghost" size="icon" aria-label="Previous day" title="Previous day" onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <Input type="date" className="w-40" aria-label="Daily date" value={date} onChange={event => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) onDate(event.target.value); }} />
      <Button variant="ghost" size="icon" aria-label="Next day" title="Next day" onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
      <Button variant="outline" onClick={() => onDate(today)}>Today</Button>
      <Button variant="outline" className="sm:ml-auto" disabled={exporting || !groups.length} aria-busy={exporting} onClick={() => void exportPdf()}><Download aria-hidden="true" />Export PDF</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!groups.length && <div className="space-y-3 py-8 text-center"><p className="text-sm text-muted-foreground">No tasks scheduled.</p>{canManage && <Button variant="outline" disabled={saving || !directory.projects.some(project => !project.archived)} onClick={() => onNew(date, "")}><Plus aria-hidden="true" />Add task</Button>}</div>}
    {groups.map(group => <section key={group.id || "unassigned"} className="min-w-0 overflow-hidden rounded-xl border border-border" aria-label={`Daily tasks for ${group.name}`}>
      <header className="flex flex-wrap items-center gap-2 bg-muted p-3"><h3 className="min-w-0 flex-1 font-semibold wrap-anywhere">{group.name}</h3>
        <Button variant="ghost" size="icon" aria-label={`Export PDF for ${group.name}`} title={`Export PDF for ${group.name}`} disabled={exporting} onClick={() => void exportPdf(group.id)}><Download aria-hidden="true" /></Button>
        {canManage && <Button variant="outline" disabled={saving || !directory.projects.some(project => !project.archived) || (!!group.id && !directory.members.some(member => member.id === group.id && member.active))} onClick={() => onNew(date, group.id)}><Plus aria-hidden="true" />Add task</Button>}
      </header>
      <TasksTable tasks={group.tasks} today={today} onEdit={onEdit} onUpdate={onUpdate} label={`Daily table for ${group.name}`} order={orders[group.id] || null} onOrder={order => setOrders(previous => ({ ...previous, [group.id]: order }))} />
    </section>)}
  </div>;
}
