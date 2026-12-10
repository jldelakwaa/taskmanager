"use client";
import { ContentLoading } from "./loading-state";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Button } from "./ui/button";

import { useRef, useState } from "react";
import { workspaceRequest } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { RotateCcw, RefreshCw } from "lucide-react";

type Row = { id: string; title: string; version: number };
type Page = { items: Row[]; nextCursor: string | null };

export function ArchivedTasks() {
  const { saving, setTaskArchived, error: saveError } = useWorkspaceData();
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const generation = useRef(0);
  const summary = useRef<HTMLElement>(null);
  async function load(cursor?: string) {
    const current = ++generation.current;
    setLoading(true); setError(""); setConfirm(null);
    try {
      const next = await workspaceRequest<Page>(`/tasks?archived=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (generation.current === current) setPage(previous => ({ ...next, items: cursor ? [...previous.items, ...next.items] : next.items }));
    } catch { if (generation.current === current) setError("Unable to load archived tasks. Try refreshing the list."); }
    finally { if (generation.current === current) setLoading(false); }
  }
  const selected = page.items.find(task => task.id === confirm);
  return <>
    <details className="archived-tasks space-y-4 border-t border-border p-4 text-sm sm:p-5" onToggle={event => { if (event.currentTarget.open) void load(); }}>
      <summary ref={summary} className="cursor-pointer py-1 font-medium">Archived tasks</summary>
      <div className="flex items-start justify-between gap-3"><p className="text-xs leading-relaxed text-muted-foreground">Archived tasks keep their history. Restore a task to show it in active views again.</p><Button type="button" variant="ghost" size="icon" aria-label="Refresh archived tasks" title="Refresh archived tasks" disabled={loading || saving} onClick={() => void load()}><RefreshCw aria-hidden="true" /></Button></div>
      {(error || saveError) && !selected && <p role="alert" className="text-destructive">{error || saveError}</p>}
      {loading && <ContentLoading label="Loading archived tasks…" />}
      {!loading && !error && !page.items.length && <p className="py-5 text-center text-muted-foreground">No archived tasks.</p>}
      <ul className="grid list-none gap-2">{page.items.map(task => <li key={task.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border p-3">
        <span className="min-w-0 wrap-anywhere">{task.title}</span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Restore ${task.title}`} title={`Restore ${task.title}`} disabled={saving || loading} onClick={() => setConfirm(task.id)}><RotateCcw aria-hidden="true" /></Button>
      </li>)}</ul>
      {page.nextCursor && <Button type="button" variant="outline" disabled={loading || saving} onClick={() => void load(page.nextCursor!)}>Load more archived tasks</Button>}
    </details>
    {selected && <FormDialog title="Restore task" closeLabel="Close task restoration" busy={saving || loading} onClose={() => setConfirm(null)}>
      <p className="text-sm leading-relaxed wrap-anywhere">Restore <strong>{selected.title}</strong>? It will appear in active task views again.</p>
      {(error || saveError) && <p role="alert" className="text-sm text-destructive">{error || saveError}</p>}
      <FormDialogFooter><Button type="button" variant="outline" disabled={saving || loading} onClick={() => setConfirm(null)}>Cancel</Button><Button type="button" disabled={saving || loading} aria-busy={saving || loading} onClick={async () => { if (await setTaskArchived(selected.id, selected.version, false)) { await load(); summary.current?.focus(); } }}>Confirm restore</Button></FormDialogFooter>
    </FormDialog>}
  </>;
}
