"use client";

import { Fragment, useEffect, useId, useState } from "react";
import Link from "next/link";
import { RichTextView } from "./rich-text-view";
import {
  Building2,
  MapPin,
  CalendarDays,
  ArrowLeft,
  Eye,
  ChevronDown,
  ChevronRight,
  FolderClosed,
  Pencil,
  Search,
} from "lucide-react";
import { workspaceToday } from "@/lib/workspace-client";
import type { Project } from "@/lib/workspace-directory";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { ProjectTasks } from "./project-tasks";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import { Progress } from "./ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { useUrlQuery, replaceUrlQuery } from "./use-url-query";

const projectDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
function projectDates(project: Project) {
  const start = project.startDate && new Date(project.startDate + "T00:00:00Z");
  const end = project.targetDate && new Date(project.targetDate + "T00:00:00Z");
  if (start && end) {
    if (project.startDate === project.targetDate) return projectDate.format(start);
    return projectDate.format(start) + " – " + projectDate.format(end);
  }
  if (start) return "From " + projectDate.format(start);
  if (end) return "Until " + projectDate.format(end);
  return "";
}

export function ProjectsPanel({
  onEdit,
  projectId,
}: {
  projectId?: string;
  onEdit: (project: Project | null) => void;
}) {
  const { directory, saving, remote, summaryFor, ensureMonth } = useWorkspaceData();
  const actions = useTaskActions();
  const today = workspaceToday(directory.settings.timezone),
    month = today.slice(0, 7);
  useEffect(() => {
    void ensureMonth(month);
  }, [month, ensureMonth]);
  const summary = summaryFor(month);
  const [query, setQuery] = useState("");
  const params = useUrlQuery();
  const expanded = params.get("project");
  const setExpanded = (value: string | null) => {
    const query = new URLSearchParams(window.location.search);
    if (value) query.set("project", value);
    else query.delete("project");
    replaceUrlQuery(window.location.pathname, query);
  };
  const id = useId();
  const projects = directory.projects.filter(
    (project) =>
      !project.archived &&
      `${project.name} ${project.description} ${project.clientName || ""} ${project.siteAddress || ""}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function toggle(project: Project) {
    setExpanded(expanded === project.id ? null : project.id);
  }
  const selectedId = projectId || (!remote ? params.get("viewProject") : null);
  if (selectedId) {
    const project = directory.projects.find((p) => p.id === selectedId && !p.archived);
    return (
      <section aria-label="Project details" className="min-w-0 space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={remote ? "/admin/projects" : "?"}>
            <ArrowLeft aria-hidden />
            Projects
          </Link>
        </Button>
        {!project ? (
          <p role="alert">This project is unavailable.</p>
        ) : (
          <>
            <header className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
              <div className="flex items-start gap-3 p-4 sm:gap-4 sm:px-5">
                <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary text-primary">
                  <FolderClosed className="size-5" aria-hidden />
                </div>
                <div className="min-w-0 flex-1 self-center space-y-1">
                  <h2 className="text-lg font-semibold leading-snug wrap-anywhere sm:text-xl">
                    {project.name}
                  </h2>
                  {project.description && (
                    <div className="text-muted-foreground">
                      <RichTextView doc={project.descriptionDoc} text={project.description} />
                    </div>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  data-project-edit={project.id}
                  aria-label={"Edit " + project.name}
                  title={"Edit " + project.name}
                  disabled={saving}
                  onClick={() => onEdit(project)}
                >
                  <Pencil aria-hidden />
                </Button>
              </div>
              {(project.clientName || project.siteAddress || project.startDate || project.targetDate) && (
                <dl className="grid gap-3 border-t border-border bg-muted/40 px-4 py-3 text-sm sm:auto-cols-fr sm:grid-flow-col sm:gap-5 sm:px-5">
                  {[
                    { label: "Client", value: project.clientName, Icon: Building2 },
                    { label: "Site address", value: project.siteAddress, Icon: MapPin },
                    { label: "Project dates", value: projectDates(project), Icon: CalendarDays },
                  ].map(
                    ({ label, value, Icon }) =>
                      value && (
                        <div
                          key={label}
                          className="min-w-0 space-y-1 sm:not-first:border-l sm:not-first:border-border sm:not-first:pl-5"
                        >
                          <dt className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                            <Icon aria-hidden className="size-4 shrink-0 text-primary" />
                            {label}
                          </dt>
                          <dd className="pl-6 font-medium whitespace-pre-line wrap-anywhere">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              )}
            </header>
            <div className="min-w-0 rounded-xl border border-border bg-card text-sm">
              <ProjectTasks standalone key={project.id} project={project} today={today} />
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <section aria-label="Project directory" className="min-w-0 space-y-4 text-sm text-foreground">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-0 sm:max-w-xs">
          <Label htmlFor={`${id}-search`} className="sr-only">
            Search projects
          </Label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
          />
          <Input
            id={`${id}-search`}
            placeholder="Search projects…"
            className="bg-card pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <span className="text-xs text-muted-foreground" role="status">
          {projects.length} {projects.length === 1 ? "project" : "projects"}
        </span>
        <CreateButton
          item="Project"
          label="Project"
          data-project-create
          className="ml-auto"
          disabled={saving}
          onClick={() => onEdit(null)}
        />
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
        <Table
          className="table-fixed"
          containerProps={{ role: "region", "aria-label": "Projects table", tabIndex: 0 }}
        >
          <colgroup>
            <col />
            <col className="w-0 md:w-28" />
            <col className="w-0 md:w-52" />
            <col className="w-24 sm:w-36" />
          </colgroup>
          <TableHeader>
            <TableRow className="border-border">
              <TableHead scope="col" className="px-3">
                Project
              </TableHead>
              <TableHead scope="col" className="px-0 md:px-3" title="All recorded tasks">
                <span className="hidden md:inline">Total tasks</span>
              </TableHead>
              <TableHead scope="col" className="px-0 md:px-3">
                <span className="hidden md:inline">Completion</span>
              </TableHead>
              <TableHead scope="col" className="px-3">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project) => {
              const counts = summary?.projects[project.id] ||
                summary?.projects[project.name] || { total: 0, done: 0 };
              const percent = counts.total ? Math.round((counts.done / counts.total) * 100) : 0;
              const open = expanded === project.id,
                panelId = `${id}-tasks-${project.id}`,
                Icon = open ? ChevronDown : ChevronRight;
              return (
                <Fragment key={project.id}>
                  <TableRow className={open ? "border-border bg-secondary/30" : "border-border"}>
                    <TableCell className="whitespace-normal px-3 py-3">
                      <div className="flex min-w-0 items-start gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${open ? "Collapse" : "Expand"} tasks for ${project.name}`}
                          title={`${open ? "Collapse" : "Expand"} tasks for ${project.name}`}
                          aria-expanded={open}
                          aria-controls={panelId}
                          onClick={() => toggle(project)}
                        >
                          <Icon aria-hidden="true" />
                        </Button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <Button
                              variant="link"
                              className="h-auto min-h-9 max-w-full justify-start px-0 text-left font-medium whitespace-normal text-foreground wrap-anywhere"
                              aria-expanded={open}
                              aria-controls={panelId}
                              onClick={() => toggle(project)}
                            >
                              {project.name}
                            </Button>
                            {project.clientName && (
                              <Badge
                                variant="progress"
                                className="max-w-full whitespace-normal wrap-anywhere"
                                title="Client"
                              >
                                <span className="sr-only">Client </span>
                                {project.clientName}
                              </Badge>
                            )}
                            {(project.startDate || project.targetDate) && (
                              <Badge
                                variant="secondary"
                                className="max-w-full whitespace-normal"
                                title="Project dates"
                              >
                                <span className="sr-only">Project dates </span>
                                {project.startDate || "…"} – {project.targetDate || "…"}
                              </Badge>
                            )}
                          </div>
                          {project.targetDate &&
                            project.targetDate < today &&
                            project.status !== "Completed" && (
                              <span className="ml-2 text-xs text-destructive">Past target</span>
                            )}
                          {project.description && (
                            <p
                              className="line-clamp-1 text-xs text-muted-foreground"
                              title={project.description}
                            >
                              {project.description}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground md:hidden">
                            <span>
                              {summary ? counts.total : "—"} {counts.total === 1 ? "task" : "tasks"}
                            </span>
                            {counts.total > 0 && (
                              <>
                                <span>{percent}%</span>
                                <Progress
                                  aria-label={`${project.name} completion`}
                                  value={percent}
                                  className="h-1.5 w-20"
                                />
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-0 py-3 tabular-nums md:px-3">
                      <div className="hidden md:block">
                        <Button
                          variant="link"
                          className="h-8 px-0"
                          aria-label={`View tasks for ${project.name}`}
                          title={`View tasks for ${project.name}`}
                          aria-expanded={open}
                          aria-controls={panelId}
                          onClick={() => setExpanded(project.id)}
                        >
                          {summary ? counts.total : "—"}
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="px-0 py-3 md:px-3">
                      <div className="hidden md:block">
                        {counts.total ? (
                          <div className="space-y-2">
                            <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                              <span>
                                {counts.done}/{counts.total}
                              </span>
                              <span>{percent}%</span>
                            </div>
                            <Progress
                              aria-label={`${project.name} completion`}
                              value={percent}
                              className="h-1.5"
                            />
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-2 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button asChild size="icon" variant="ghost">
                          <Link
                            prefetch={false}
                            href={
                              remote
                                ? "/admin/projects/" + encodeURIComponent(project.id)
                                : "?viewProject=" + encodeURIComponent(project.id)
                            }
                            aria-label={"View " + project.name}
                            title={"View " + project.name}
                          >
                            <Eye aria-hidden />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          data-project-edit={project.id}
                          aria-label={`Edit ${project.name}`}
                          title={`Edit ${project.name}`}
                          disabled={saving}
                          onClick={() => onEdit(project)}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <CreateButton
                          item="Task"
                          size="icon"
                          label={`Add task to ${project.name}`}
                          disabled={saving}
                          onClick={() => {
                            setExpanded(project.id);
                            actions.create({ project: remote ? project.id : project.name, date: today });
                          }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={4} className="bg-muted/30 p-0">
                        <div id={panelId} className="min-w-0">
                          <ProjectTasks project={project} today={today} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
            {!projects.length && (
              <TableRow>
                <TableCell colSpan={4} className="h-40 p-6 text-center">
                  <FolderClosed aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" />
                  <h3 className="font-medium">{query ? "No matching projects" : "No projects yet"}</h3>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
