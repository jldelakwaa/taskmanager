"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { LoaderCircle, RefreshCw, Search, X, Table2, ChartGantt, Download } from "lucide-react";
import type { Project } from "@/lib/workspace-directory";
import { moveProjectRow } from "@/lib/project-order.mjs";
import { projectWbsNumbers, sortProjectTasks } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { TasksTable } from "./task-views";
import dynamic from "next/dynamic";
import { TaskTableCard } from "./task-table-card";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { StatusLabel } from "./ui/task-status-select";
import { STATUSES } from "@/lib/preview-tasks";

const ProjectGantt = dynamic(() => import("./project-gantt").then((module) => module.ProjectGantt), {
  loading: () => (
    <div role="status" className="p-6 text-sm text-muted-foreground">
      Loading Gantt…
    </div>
  ),
});

export function ProjectTasks({
  project,
  today,
  standalone = false,
}: {
  standalone?: boolean;
  project: Project;
  today: string;
}) {
  const {
    directory,
    tasks,
    remote,
    saving,
    moveTask,
    role,
    progressPending,
    loadProject,
    projectLoaded,
    projectStale,
  } = useWorkspaceData();
  const actions = useTaskActions();
  const [view, setView] = useState<"table" | "gantt">("table");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [moving, setMoving] = useState<{ id: string; numbers: Record<string, string> } | null>(null);
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const loaded = projectLoaded(project.id);
  const stale = projectStale(project.id);
  const label = useId();
  useEffect(() => {
    if (loaded && !stale) return;
    let active = true;
    // The rendered snapshot has invalidated this project, even if the provider's
    // previous snapshot ref is still waiting for its effect after a refresh.
    void loadProject(project.id, true).then((ok) => {
      if (active && !ok) setError("Could not load tasks. Retry to reconnect.");
    });
    return () => {
      active = false;
    };
  }, [project.id, loaded, stale, loadProject]);
  const projectRows = useMemo(
    () => tasks.filter((task) => (remote ? task.projectId === project.id : task.project === project.name)),
    [tasks, remote, project.id, project.name],
  );
  const savedNumbers = useMemo(() => projectWbsNumbers(projectRows), [projectRows]);
  const wbsNumbers = moving?.numbers ?? savedNumbers;
  const rows = useMemo(
    () =>
      projectRows.filter(
        (task) =>
          (status === "all" || task.status === status) &&
          `${wbsNumbers[task.id]} ${task.title}`
            .toLocaleLowerCase()
            .includes(query.trim().toLocaleLowerCase()),
      ),
    [projectRows, status, query, wbsNumbers],
  );
  const filtered = !!query.trim() || status !== "all";
  const ordered = useMemo(() => sortProjectTasks(projectRows, wbsNumbers), [projectRows, wbsNumbers]);
  const canMove = role === "Admin" && !project.archived && ordered.length > 1 && !filtered;
  const locked =
    stale || refreshing || saving || !!moving || ordered.some((task) => progressPending(task.id));
  async function reorder(from: number, to: number) {
    if (!canMove || locked || from === to) return;
    setMoving({
      id: ordered[from].id,
      numbers: Object.fromEntries(
        moveProjectRow(ordered, from, to).map((task, i) => [task.id, String(i + 1)]),
      ),
    });
    setError("");
    try {
      if (!(await moveTask(project.id, ordered, from, to)))
        setError("Could not reorder tasks. Refresh the project and try again.");
    } finally {
      setMoving(null);
    }
  }
  const views = (
    <div
      role="group"
      aria-label={`Task view for ${project.name}`}
      className="flex gap-1 rounded-lg bg-secondary p-1"
    >
      <Button
        variant={view === "table" ? "default" : "ghost"}
        aria-pressed={view === "table"}
        onClick={() => setView("table")}
      >
        <Table2 aria-hidden="true" />
        Table
      </Button>
      <Button
        variant={view === "gantt" ? "default" : "ghost"}
        aria-pressed={view === "gantt"}
        onClick={() => setView("gantt")}
      >
        <ChartGantt aria-hidden="true" />
        Gantt
      </Button>
    </div>
  );
  async function reload() {
    setError("");
    setRefreshing(true);
    if (!(await loadProject(project.id, true))) setError("Could not load tasks. Retry to reconnect.");
    setRefreshing(false);
  }
  async function exportPdf() {
    setExporting(true);
    setExportError("");
    try {
      const { buildProjectPdf } = await import("@/lib/project-pdf");
      const doc = await buildProjectPdf(
        directory.settings.name,
        project,
        projectRows,
        directory.members,
        today,
        directory.settings.timezone || "Asia/Manila",
      );
      doc.save(
        `${
          project.name
            .replace(/[^a-z0-9 _-]/gi, "")
            .trim()
            .slice(0, 70) || "project"
        }-report.pdf`,
      );
    } catch {
      setExportError("Could not export the project PDF. Please try again.");
    } finally {
      setExporting(false);
    }
  }
  const controls = (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Download PDF for ${project.name}`}
        title={`Download PDF for ${project.name}`}
        pending={exporting}
        disabled={!loaded || stale || refreshing || exporting || saving}
        onClick={() => void exportPdf()}
      >
        <Download aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Refresh tasks for ${project.name}`}
        title={`Refresh tasks for ${project.name}`}
        disabled={saving || stale || refreshing || !loaded}
        onClick={() => void reload()}
      >
        <RefreshCw aria-hidden="true" className={refreshing || stale ? "motion-safe:animate-spin" : ""} />
      </Button>
      <CreateButton
        item="Task"
        disabled={saving}
        label={`Add task to ${project.name}`}
        onClick={() => actions.create({ project: remote ? project.id : project.name, date: today })}
      />
    </>
  );
  return (
    <section
      aria-labelledby={label}
      aria-busy={!error && (!loaded || stale || refreshing)}
      className="min-w-0 space-y-3 p-3 sm:p-4"
    >
      <h3 id={label} className="sr-only">
        Tasks for {project.name}
      </h3>
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
        {standalone ? <h3 className="font-semibold">Tasks</h3> : views}
        <div className="ml-auto flex items-center gap-1">{controls}</div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-full sm:max-w-xs sm:basis-48">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
          />
          <Input
            aria-label={`Search tasks in ${project.name}`}
            placeholder="Search tasks…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="bg-card pl-9 pr-10"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-0.5 top-0.5"
              aria-label="Clear task search"
              title="Clear task search"
              onClick={() => setQuery("")}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className="min-w-0 flex-1 basis-32 sm:max-w-44">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label={`Filter task status for ${project.name}`} className="bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  <StatusLabel status={value} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {loaded && (
          <span role="status" className="text-xs text-muted-foreground">
            {filtered ? `${rows.length} of ${projectRows.length}` : rows.length}{" "}
            {rows.length === 1 ? "task" : "tasks"}
          </span>
        )}
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setQuery("");
              setStatus("all");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {exportError && (
        <p role="alert" className="text-sm text-destructive">
          {exportError}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive"
        >
          <span>{error}</span>
          <Button variant="outline" disabled={saving || refreshing} onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      )}
      {!loaded && !error ? (
        <div role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          Loading project tasks…
        </div>
      ) : (
        loaded && (
          <>
            {(standalone || view === "table") && (
              <TaskTableCard label={`Project task list for ${project.name}`}>
                <TasksTable
                  projectContext
                  reorder={canMove ? reorder : undefined}
                  movingId={moving?.id}
                  reorderDisabled={locked}
                  wbsNumbers={wbsNumbers}
                  tasks={rows}
                  today={today}
                  onEdit={actions.open}
                  onUpdate={actions.update}
                  label={`Tasks table for ${project.name}`}
                  scrollClassName="max-h-[min(60dvh,36rem)] overflow-auto"
                  emptyLabel={filtered ? "No matching tasks" : "No tasks yet"}
                />
              </TaskTableCard>
            )}
            {standalone && <h3 className="pt-3 font-semibold">Gantt</h3>}
            {(standalone || view === "gantt") && (
              <ProjectGantt
                tasks={rows}
                today={today}
                wbsNumbers={wbsNumbers}
                onEdit={actions.open}
                label={`Gantt for ${project.name}`}
                emptyLabel={filtered ? "No matching tasks" : "No tasks yet"}
              />
            )}
          </>
        )
      )}
    </section>
  );
}
