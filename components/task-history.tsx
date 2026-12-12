"use client";
import { ContentLoading } from "./loading-state";
import { FormDialog } from "./form-dialog";
import { Button } from "./ui/button";

import { useEffect, useState } from "react";
import { Info, RefreshCw } from "lucide-react";
import { workspaceRequest, WorkspaceRequestError } from "@/lib/workspace-client";
import type { ActivityPage, TaskActivity } from "@/lib/activity-types";
import { useWorkspaceData } from "./workspace-data";

function localTimestamp(value: string, timezone: string) {
  return Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium", timeZone: timezone }).format(new Date(value)) : value;
}

export function ActivityFeed({ kind, query, timezone, onHistory }: {
  kind: "report" | "history"; query: Record<string, string>; timezone: string;
  onHistory?: (event: TaskActivity) => void;
}) {
  const [data, setData] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const displayTimezone = data?.timezone || timezone;
  const params = new URLSearchParams({ ...query, limit: "50" }).toString();
  useEffect(() => {
    const controller = new AbortController();
    workspaceRequest<ActivityPage>(`/${kind}?${params}`, "GET", undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Unable to load activity.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, params, retry]);

  function reload() { setData(null); setError(""); setLoading(true); setRetry(value => value + 1); }
  async function more() {
    if (!data?.nextCursor || loading) return;
    setLoading(true); setError("");
    try {
      const result = await workspaceRequest<ActivityPage>(`/${kind}?${params}&cursor=${encodeURIComponent(data.nextCursor)}`);
      setData(current => ({ ...result, items: [...(current?.items ?? []), ...result.items] }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load more activity.");
      if (cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setData(null);
    } finally { setLoading(false); }
  }
  return <section className="mt-4 min-w-0 space-y-4 text-sm text-foreground" aria-label={kind === "report" ? "Daily activity" : "Task history events"} aria-busy={loading}>
    <div className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
      <Button type="button" variant="ghost" size="icon" aria-label="Activity information" title="Activity information" onClick={() => setInfoOpen(true)}><Info aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label="Refresh activity" title="Refresh activity" disabled={loading} onClick={reload}><RefreshCw aria-hidden="true" /></Button>
    </div>
    {data?.summary && <>
      <div className="activity-summary grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Activity summary">
        {([ ["Tasks touched", data.summary.tasks], ["Completed", data.summary.completed], ["Started", data.summary.started], ["On hold", data.summary.on_hold], ["Reopened", data.summary.reopened], ["Recorded changes", data.summary.events] ] as const).map(([label, value]) =>
          <div className="grid gap-2 rounded-lg border border-border bg-muted p-4" key={label}><span className="text-xs text-muted-foreground">{label}</span><strong className="text-2xl tabular-nums">{value}</strong></div>)}
      </div>
    </>}
    {error && <div role="alert" className="space-y-3 rounded-lg border border-destructive/30 p-4 text-destructive">{error} <Button type="button" variant="outline" onClick={reload} disabled={loading}>Retry activity</Button></div>}
    {loading && !data && <ContentLoading label="Loading activity…" />}
    {data && !data.items.length && <div className="py-8 text-center"><h3 className="font-medium">No recorded activity</h3></div>}
    <ol className="grid list-none gap-3">
      {data?.items.map(event => <li key={event.id} className="activity-event min-w-0 space-y-2 rounded-lg border border-border bg-card p-4 wrap-anywhere" data-event-id={event.id}>
        <div className="flex flex-col justify-between gap-2 text-xs sm:flex-row"><strong className="text-primary">{event.action}</strong><time className="text-muted-foreground" dateTime={event.at}>{localTimestamp(event.at, displayTimezone)}</time></div>
        <h3 className="font-medium">{event.title}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground"><strong>{event.actorName}</strong> · {event.projectName} · <span>{event.status}</span></p>
        {event.changes.length ? <details>
          <summary className="cursor-pointer py-2 text-sm font-medium text-primary">View changes ({event.changes.length})</summary>
          <dl className="mt-2 grid gap-3">{event.changes.map(change => <div className="min-w-0 border-t border-border pt-3" key={change.field}>
            <dt className="mb-1 text-xs font-medium">{change.label}</dt><dd className="max-h-50 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed wrap-anywhere">
              <span>{change.before === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.before, displayTimezone) : change.before}</span>
              <span aria-hidden="true"> → </span>
              <span>{change.after === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.after, displayTimezone) : change.after}</span>
            </dd>
          </div>)}</dl>
        </details> : <p className="text-xs text-muted-foreground">Saved without field changes.</p>}
        {onHistory && <Button type="button" variant="link" className="h-auto px-0 py-2" onClick={() => onHistory(event)}>View task history</Button>}
      </li>)}
    </ol>
    {infoOpen && <FormDialog title="Activity information" closeLabel="Close activity information" onClose={() => setInfoOpen(false)}>
      <p className="text-sm text-muted-foreground">Times use {displayTimezone}. Newest changes appear first.</p>
      <p className="text-sm leading-relaxed text-muted-foreground">Counts include each task’s initial status. A task can appear in several status counts; every completion and reopening stays in the log.</p>
    </FormDialog>}
    {data?.nextCursor && <Button type="button" variant="outline" disabled={loading} onClick={() => void more()}>{loading ? "Loading…" : "Load more activity"}</Button>}
  </section>;
}

export function TaskHistory({ taskId, version }: { taskId: string; version?: number }) {
  const { directory } = useWorkspaceData();
  const [open, setOpen] = useState(false);
  return <details className="task-history-panel border-t border-border pt-4" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer py-2 text-sm font-medium text-primary">Task history</summary>
    {open && <ActivityFeed key={`${taskId}-${version}`} kind="history" query={{ taskId }} timezone={directory.settings.timezone || "Asia/Manila"} />}
  </details>;
}

export function TaskHistoryDialog({ taskId, title, onClose }: { taskId: string; title: string; onClose: () => void }) {
  const { directory } = useWorkspaceData();
  return <FormDialog title="Task history" closeLabel="Close task history" onClose={onClose} className="sm:max-w-3xl">
    <p className="text-sm text-muted-foreground wrap-anywhere">{title}</p>
    <ActivityFeed kind="history" query={{ taskId }} timezone={directory.settings.timezone || "Asia/Manila"} />
  </FormDialog>;
}
