"use client";

import { useId, useState } from "react";
import { Archive, ArchiveRestore, FolderClosed, Pencil, Plus, Search } from "lucide-react";
import type { Project } from "@/lib/workspace-directory";
import { useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Progress } from "./ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function ProjectsPanel({ onEdit, onToggle }: {
  onEdit: (project: Project | null) => void;
  onToggle: (project: Project) => Promise<void>;
}) {
  const { directory, saving } = useWorkspaceData();
  const tasks = useWorkspaceTasks();
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const id = useId();
  const projects = directory.projects.filter(project =>
    (archived || !project.archived) &&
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
        <Label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-normal">
          <input type="checkbox" className="size-4 accent-primary" checked={archived} onChange={event => setArchived(event.target.checked)} />
          Include archived
        </Label>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
        <p className="border-b border-border px-4 py-3 text-xs text-muted-foreground sm:hidden">Swipe the table to see more details. Actions stay on the right.</p>
        <Table className="min-w-[720px]" containerProps={{ role: "region", "aria-label": "Projects table", tabIndex: 0 }}>
          <TableHeader className="bg-muted/50">
            <TableRow className="border-border">
              <TableHead scope="col" className="px-4 text-muted-foreground">Project</TableHead>
              <TableHead scope="col" className="px-4 text-muted-foreground">Status</TableHead>
              <TableHead scope="col" className="px-4 text-muted-foreground">Tasks</TableHead>
              <TableHead scope="col" className="px-4 text-muted-foreground">Completion</TableHead>
              <TableHead scope="col" className="sticky right-0 bg-card px-4 text-muted-foreground">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map(project => {
              const assigned = tasks.filter(task => task.project === project.name);
              const done = assigned.filter(task => task.status === "Done").length;
              const percent = assigned.length ? Math.round(done / assigned.length * 100) : 0;
              return (
                <TableRow key={project.id} className="border-border">
                  <TableCell className="min-w-60 max-w-sm whitespace-normal p-4 wrap-anywhere">
                    <strong className="font-medium">{project.name}</strong>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{project.description || "No description"}</p>
                  </TableCell>
                  <TableCell className="p-4"><Badge variant={project.archived ? "outline" : "secondary"}>{project.archived ? "Archived" : "Active"}</Badge></TableCell>
                  <TableCell className="p-4 tabular-nums">{assigned.length}</TableCell>
                  <TableCell className="p-4">
                    <div className="grid min-w-36 gap-2">
                      <span className="text-xs text-muted-foreground">{done} of {assigned.length} completed</span>
                      <Progress aria-label={`${project.name} completion`} value={percent} className="h-1.5" />
                    </div>
                  </TableCell>
                  <TableCell className="sticky right-0 bg-card p-3">
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" aria-label={`Edit ${project.name}`} title={`Edit ${project.name}`} disabled={saving} onClick={() => onEdit(project)}><Pencil aria-hidden="true" /></Button>
                      <Button variant="ghost" size="icon" aria-label={`${project.archived ? "Restore" : "Archive"} ${project.name}`} title={`${project.archived ? "Restore" : "Archive"} ${project.name}`} disabled={saving} onClick={() => void onToggle(project)}>{project.archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}</Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!projects.length && <TableRow><TableCell colSpan={5} className="h-40 p-6 text-center">
              <FolderClosed aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" />
              <h3 className="font-medium">No matching projects</h3>
              <p className="mt-1 text-sm text-muted-foreground">{query || archived ? "Try another search or include archived projects." : "Create a project to organize your team's tasks."}</p>
            </TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
