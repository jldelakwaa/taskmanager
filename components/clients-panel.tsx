"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { type Resource } from "@/lib/dispatch";
import { workspaceToday } from "@/lib/workspace-client";
import { useSchedule } from "./use-schedule";
import { useWorkspaceData } from "./workspace-data";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Badge } from "./ui/badge";
import { Table, TableHeader, TableHead, TableRow, TableCell, TableBody, TableCaption } from "./ui/table";
import { ContentLoading } from "./loading-state";
import { ResourceSearch } from "./dispatch-controls";

import { ResourceDialog } from "./dispatch-directory";

// Treat local and international Philippine mobile prefixes alike in a full number.
function phoneDigits(value: string) {
  return value.replace(/\D/g, "").replace(/^(?:63|0)(9\d{9})$/, "$1");
}

export default function ClientsPanel() {
  const { directory } = useWorkspaceData();
  const { data, error, reload } = useSchedule(workspaceToday(directory.settings.timezone));
  const kind = "client";
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Resource | null>(null);
  const digits = /^[+()\d .-]+$/.test(query) ? phoneDigits(query) : "";
  const rows = data?.resources.filter(
    (r) =>
      r.kind === kind &&
      ([r.name, r.details.email, ...(r.details.sites || []).flatMap((s) => Object.values(s))]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()) ||
        (digits &&
          r.details.sites?.some(
            (s) => phoneDigits(s.phone).includes(digits) || s.phone.replace(/\D/g, "").includes(digits),
          ))),
  );
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ResourceSearch label="Search clients" placeholder="Search clients…" value={query} onChange={setQuery} />
        {rows && <span role="status" className="text-xs text-muted-foreground">{rows.length} {rows.length === 1 ? "client" : "clients"}</span>}
        <CreateButton
          className="ml-auto"
          disabled={!data}
          item="Client"
          onClick={() =>
            setEditing({ id: "", version: 0, name: "", active: true, kind, details: { notes: "" } })
          }
        />
      </div>
      {error ? (
        <p role="alert">
          {error} <Button onClick={reload}>Retry</Button>
        </p>
      ) : !rows ? (
        <ContentLoading label="Loading clients…" />
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
          <Table className="table-fixed" aria-label="Clients">
            {!rows.length && (
              <TableCaption className="mt-0 p-6 text-center">
                {query ? "No matches." : "No clients yet."}
              </TableCaption>
            )}
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="px-3">
                  Client
                </TableHead>
                <TableHead scope="col" className="hidden px-3 md:table-cell">
                  Email
                </TableHead>
                <TableHead scope="col" className="hidden px-3 md:table-cell">
                  Site &amp; contact
                </TableHead>
                <TableHead scope="col" className="w-20 text-right px-3">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const d = r.details,
                  action = "Edit " + r.name;
                const info = d.email;
                const details = d.sites
                  ?.map((s) => [s.site, s.contact, s.phone].filter(Boolean).join(" · "))
                  .join("\n");
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-normal wrap-anywhere px-3 py-3">
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        <span className="min-w-0">{r.name}</span>
                        {!r.active && <Badge variant="todo">Inactive</Badge>}
                      </div>
                      <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground md:hidden">
                        {[info, details].filter(Boolean).join("\n")}
                      </p>
                    </TableCell>
                    {[info, details].map((text, i) => (
                      <TableCell
                        key={i}
                        className="hidden whitespace-pre-line wrap-anywhere px-3 py-3 md:table-cell"
                      >
                        {text || "—"}
                      </TableCell>
                    ))}
                    <TableCell className="text-right px-3">
                      <Button
                        variant="ghost"
                        size="icon"
                        title={action}
                        aria-label={action}
                        onClick={() => setEditing(r)}
                      >
                        <Pencil />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {editing && (
        <ResourceDialog
          row={editing}
          resources={data?.resources || []}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </section>
  );
}
