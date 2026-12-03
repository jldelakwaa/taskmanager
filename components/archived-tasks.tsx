"use client";
import { ContentLoading } from "./loading-state";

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
  async function load(cursor?: string) {
    const current = ++generation.current;
    setLoading(true); setError(""); setConfirm(null);
    try {
      const next = await workspaceRequest<Page>(`/tasks?archived=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      if (generation.current === current) setPage(previous => ({ ...next, items: cursor ? [...previous.items, ...next.items] : next.items }));
    } catch { if (generation.current === current) setError("Unable to load archived tasks. Try refreshing the list."); }
    finally { if (generation.current === current) setLoading(false); }
  }
  return <details className="archived-tasks" onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary>Archived tasks</summary>
    <p className="workspace-form-note">Archived tasks keep their history. Restore a task to show it in active views again.</p>
    <button type="button" className="secondary-button record-icon-action" aria-label="Refresh archived tasks" title="Refresh archived tasks" disabled={loading || saving} onClick={() => void load()}><RefreshCw size={16} /></button>
    {(error || saveError) && <p role="alert">{error || saveError}</p>}
    {loading && <ContentLoading label="Loading archived tasks…" />}
    {!loading && !error && !page.items.length && <p>No archived tasks.</p>}
    <ul>{page.items.map(task => <li key={task.id}>
      <span>{task.title}</span>
      {confirm === task.id ? <span className="archive-confirm">
        Restore this task?
        <button type="button" className="secondary-button" disabled={saving || loading} onClick={async () => { if (await setTaskArchived(task.id, task.version, false)) await load(); }}>Confirm restore</button>
        <button type="button" className="secondary-button" disabled={saving} onClick={() => setConfirm(null)}>Cancel</button>
      </span> : <button type="button" className="secondary-button record-icon-action" aria-label="Restore" title="Restore task" disabled={saving || loading} onClick={() => setConfirm(task.id)}><RotateCcw size={16} /></button>}
    </li>)}</ul>
    {page.nextCursor && <button type="button" className="secondary-button" disabled={loading || saving} onClick={() => void load(page.nextCursor!)}>Load more archived tasks</button>}
  </details>;
}
