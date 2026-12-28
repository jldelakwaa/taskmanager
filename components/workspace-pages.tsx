"use client";

import { Input } from "./ui/input";
import { Badge } from "./ui/badge";
import { Progress } from "./ui/progress";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Label } from "./ui/label";
import { useState } from "react";
import {
  CheckCheck,
  FolderClosed,
  Search,
  Users,
} from "lucide-react";
import { useWorkspaceData, useWorkspaceTasks } from "./workspace-data";

export function TeamPageContent() {
  const { directory, remote } = useWorkspaceData();
  const tasks = useWorkspaceTasks();
  const [query, setQuery] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const members = directory.members.filter(
    (person) =>
      (includeInactive || person.active) &&
      `${person.name} ${person.role} ${person.email}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="space-y-5">
      <div className="relative max-w-md">
        <Label>
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input className="pl-10"
            aria-label="Search team"
            placeholder="Search team members…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </Label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          className="size-4 accent-primary" type="checkbox"
          checked={includeInactive}
          onChange={(event) => setIncludeInactive(event.target.checked)}
        />
        Include inactive members
      </label>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {members.map((person) => {
          const assigned = tasks.filter((task) => task.assignee === person.id);
          const complete = assigned.filter(
            (task) => task.status === "Done",
          ).length;
          return (
            <article className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground [&>h3]:font-semibold [&>h3]:wrap-anywhere" key={person.id}>
              <div className="flex items-center justify-between gap-3">
                <Avatar><AvatarFallback className="bg-secondary text-primary">{person.initials}</AvatarFallback></Avatar>
                <Badge variant="outline">{person.accessRole === "Admin" ? "Company Admin" : person.accessRole}</Badge>
              </div>
              <h3>{person.name}</h3>
              <span className="block text-sm text-muted-foreground wrap-anywhere">{person.email}</span>
              <div className="flex flex-wrap gap-4 text-xs text-muted-foreground [&>span]:flex [&>span]:items-center [&>span]:gap-2">
                <span>
                  <FolderClosed size={14} />
                  {assigned.length} tasks
                </span>
                <span>
                  <CheckCheck size={14} />
                  {complete} completed
                </span>
              </div>
              <Progress value={assigned.length ? (complete / assigned.length) * 100 : 0} aria-label={`Completed tasks for ${person.name}`} className="h-2" />
              <Badge variant="outline">{person.active ? "Active member" : "Inactive member"}</Badge>
            </article>
          );
        })}
      </div>
      {!members.length && (
        <div className="space-y-2 rounded-xl border border-border bg-card p-6 text-center text-muted-foreground [&>svg]:mx-auto [&>h3]:font-semibold [&>h3]:text-foreground">
          <Users size={28} />
          <h3>No team members found</h3>
          <p>Try another name or include inactive members.</p>
        </div>
      )}
      {!remote && <div className="text-sm text-muted-foreground">Sample members do not change real account access.</div>}
    </div>
  );
}
