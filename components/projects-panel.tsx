"use client";

import { useEffect, useId, useState } from "react";
import { FolderClosed, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { workspaceToday } from "@/lib/workspace-client";
import type { Project } from "@/lib/workspace-directory";
import { useWorkspaceData } from "./workspace-data";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Progress } from "./ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function ProjectsPanel({ onEdit }: {
  onEdit: (project: Project | null) => void;
}) {
  const { directory, saving, remote, summaryFor, ensureMonth } = useWorkspaceData();
  const month=workspaceToday(directory.settings.timezone).slice(0,7);
  useEffect(() => {void ensureMonth(month);},[month,ensureMonth]);
  const summary=summaryFor(month);
  const [query, setQuery] = useState("");
  const id = useId();
  const projects = directory.projects.filter(project =>
    !project.archived &&
    `${project.name} ${project.description}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <section aria-label="Project directory" className="min-w-0 space-y-4 text-sm text-foreground">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">{projects.length} {projects.length === 1 ? "project" : "projects"}</p>
        <Button disabled={saving} onClick={() => onEdit(null)}><Plus aria-hidden="true" />New project</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative w-full sm:max-w-xs">
          <Label htmlFor={`${id}-search`} className="sr-only">Search projects</Label>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input id={`${id}-search`} placeholder="Find a project…" className="bg-card pl-9" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
        <Table className="min-w-[720px]" containerProps={{ role: "region", "aria-label": "Projects table", tabIndex: 0 }}>
          <TableHeader>
            <TableRow className="border-border">
              <TableHead scope="col" className="px-4 text-shell-header-foreground">Project</TableHead>
              <TableHead scope="col" className="px-4 text-shell-header-foreground" title="All recorded tasks">Total tasks</TableHead>
              <TableHead scope="col" className="px-4 text-shell-header-foreground">Completion</TableHead>
              <TableHead scope="col" className="sticky right-0 bg-shell-header px-4 text-shell-header-foreground">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map(project => {
              const assigned = summary?.projects[project.id] || summary?.projects[project.name] || {total:0,done:0};
              const done = assigned.done;
              const percent = assigned.total ? Math.round(done / assigned.total * 100) : 0;
              return (
                <TableRow key={project.id} className="border-border">
                  <TableCell className="min-w-60 max-w-sm whitespace-normal p-4 wrap-anywhere">
                    <strong className="font-medium">{project.name}</strong>
                    {project.description && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{project.description}</p>}
                  </TableCell>
                  <TableCell className="p-4 tabular-nums">{remote ? <Button variant="link" className="h-8 px-0" asChild><Link prefetch={false} href={`/tasks?view=table&project=${encodeURIComponent(project.id)}&month=${month}`} aria-label={`View tasks for ${project.name}`} title={`View tasks for ${project.name}`}>{summary ? assigned.total : "—"}</Link></Button> : assigned.total}</TableCell>
                  <TableCell className="p-4">
                    <div className="grid min-w-36 gap-2">
                      <span className="text-xs text-muted-foreground">{done} of {assigned.total} completed</span>
                      <Progress aria-label={`${project.name} completion`} value={percent} className="h-1.5" />
                    </div>
                  </TableCell>
                  <TableCell className="sticky right-0 bg-card p-3">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" aria-label={`Edit ${project.name}`} title={`Edit ${project.name}`} disabled={saving} onClick={() => onEdit(project)}><Pencil aria-hidden="true" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!projects.length && <TableRow><TableCell colSpan={4} className="h-40 p-6 text-center">
              <FolderClosed aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" />
              <h3 className="font-medium">No matching projects</h3>
            </TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
