"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Download, Plus, RefreshCw } from "lucide-react";
import { plannedOnDate, sortTaskRows, type TaskSort } from "@/lib/workspace-client";
import type { Task } from "@/lib/preview-tasks";
import { useWorkspaceData } from "./workspace-data";
import { TasksTable } from "./task-views";
import { Button } from "./ui/button";
import { TaskTableCard } from "./task-table-card";
import { TaskDateNavigation } from "./task-date-navigation";

export function TaskDaily({ assignmentActions, tasks, today, date, onDate, onEdit, onUpdate, onNew }: {
  assignmentActions?: ReactNode; tasks: Task[]; today: string; date: string; onDate: (date: string) => void; onEdit: (task: Task) => void;
  onUpdate: (task: Task, baseTask?:Task) => Promise<boolean>; onNew: (date: string, assignee: string) => void;
}) {
  const { directory, role, remote, saving, refreshing, refresh } = useWorkspaceData();
  const [orders, setOrders] = useState<Record<string, TaskSort>>({});
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const canManage = !remote || role === "Admin";
  const groups = useMemo(() => {
    const selected = tasks.filter(task => plannedOnDate(task, date));
    return [...new Set(selected.map(task => task.assignee))].map(id => ({ id, name: directory.members.find(member => member.id === id)?.name || "Unassigned", tasks: selected.filter(task => task.assignee === id) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks, date, directory.members]);
  async function exportPdf() {
    setExporting(true); setError("");
    try {
      const { buildDailyPdf } = await import("@/lib/daily-pdf");
      const selected = groups.map(group => ({ name: group.name, tasks: sortTaskRows(group.tasks, orders[group.id] || null) }));
      if (!selected.length) throw new Error("No tasks to export for this date.");
      const pdf = await buildDailyPdf(directory.settings.name, date, directory.settings.timezone || "Asia/Manila", selected);
      pdf.save(`daily-${date}-all.pdf`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to export. Try again."); }
    finally { setExporting(false); }
  }
  return <div className="space-y-3 p-2 sm:p-3">
    <TaskDateNavigation leading={assignmentActions} value={date} today={today} unit="date" label="Daily date" previousLabel="Previous day" nextLabel="Next day" onChange={onDate} actions={<>{remote && <Button variant="ghost" size="icon" aria-label="Refresh data" title="Refresh data" disabled={saving || refreshing} onClick={() => void refresh()}><RefreshCw aria-hidden="true" className={refreshing ? "motion-safe:animate-spin" : ""} /></Button>}<Button variant="outline" disabled={exporting || !groups.length} aria-busy={exporting} onClick={() => void exportPdf()}><Download aria-hidden="true" /><span className="hidden sm:inline">Export PDF</span><span className="sr-only sm:hidden">Export PDF</span></Button></>} />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!groups.length && <div className="space-y-3 py-8 text-center"><p className="text-sm text-muted-foreground">No tasks scheduled.</p>{canManage && <Button variant="outline" disabled={saving} onClick={() => onNew(date, "")} aria-label="Add task" title="Add task"><Plus aria-hidden="true" />Task</Button>}</div>}
    {groups.map(group => <section key={group.id || "unassigned"} aria-label={`Daily tasks for ${group.name}`} className="space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-1">
      <h3 className="min-w-0 flex-1 font-semibold wrap-anywhere">{group.name}</h3>
      {canManage && <Button variant="outline" disabled={saving || (!!group.id && !directory.members.some(member => member.id === group.id && member.active))} onClick={() => onNew(date, group.id)} aria-label="Add task" title="Add task"><Plus aria-hidden="true" />Task</Button>}
      </div>
      <TaskTableCard label={`Daily task list for ${group.name}`}>
      <TasksTable tasks={group.tasks} today={today} onEdit={onEdit} onUpdate={onUpdate} label={`Daily table for ${group.name}`} order={orders[group.id] || null} onOrder={order => setOrders(previous => ({ ...previous, [group.id]: order }))} />
      </TaskTableCard>
    </section>)}
  </div>;
}
