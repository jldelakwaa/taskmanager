"use client";
import { ContentLoading } from "./loading-state";

import { useEffect, useRef, useState } from "react";
import { X, RefreshCw } from "lucide-react";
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
  return <section className="activity-feed" aria-label={kind === "report" ? "Daily activity" : "Task history events"} aria-busy={loading}>
    <div className="activity-feed-toolbar"><span>Times shown in {displayTimezone}. Newest changes first.</span>
      <button type="button" className="secondary-button record-icon-action" aria-label="Refresh activity" title="Refresh activity" disabled={loading} onClick={reload}><RefreshCw size={16} /></button></div>
    {data?.summary && <>
      <div className="activity-summary" aria-label="Activity summary">
        {([ ["Tasks touched", data.summary.tasks], ["Completed", data.summary.completed], ["Started", data.summary.started], ["On hold", data.summary.on_hold], ["Reopened", data.summary.reopened], ["Recorded changes", data.summary.events] ] as const).map(([label, value]) =>
          <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      <p className="workspace-form-note">Status counts are unique tasks, including their initial status when created. A task may appear in several counts. Every completion and reopen remains in the log.</p>
    </>}
    {error && <div role="alert" className="workspace-notice">{error} <button type="button" className="secondary-button" onClick={reload} disabled={loading}>Retry activity</button></div>}
    {loading && !data && <ContentLoading label="Loading activity…" />}
    {data && !data.items.length && <div className="workspace-empty"><h3>No recorded activity</h3><p>{kind === "report" ? "No changes match this date and these filters." : "There are no changes visible to your account yet."}</p></div>}
    <ol className="activity-timeline">
      {data?.items.map(event => <li key={event.id} className="activity-event" data-event-id={event.id}>
        <div className="activity-event-heading"><strong>{event.action}</strong><time dateTime={event.at}>{localTimestamp(event.at, displayTimezone)}</time></div>
        <h3>{event.title}</h3>
        <p><strong>{event.actorName}</strong> · {event.projectName} · <span>{event.status}</span></p>
        {event.changes.length ? <details className="activity-changes"><summary>View changes ({event.changes.length})</summary>
          <dl>{event.changes.map(change => <div key={change.field}><dt>{change.label}</dt><dd>
            <span>{change.before === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.before, displayTimezone) : change.before}</span>
            <span aria-hidden="true"> → </span>
            <span>{change.after === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.after, displayTimezone) : change.after}</span>
          </dd></div>)}</dl>
        </details> : <p className="workspace-form-note">Saved without field changes.</p>}
        {onHistory && <button type="button" className="workspace-open-link" onClick={() => onHistory(event)}>View task history</button>}
      </li>)}
    </ol>
    {data?.nextCursor && <button type="button" className="secondary-button" disabled={loading} onClick={() => void more()}>{loading ? "Loading…" : "Load more activity"}</button>}
  </section>;
}

export function TaskHistory({ taskId, version }: { taskId: string; version?: number }) {
  const { directory } = useWorkspaceData();
  const [open, setOpen] = useState(false);
  return <details className="task-history-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Task history</summary>
    {open && <ActivityFeed key={`${taskId}-${version}`} kind="history" query={{ taskId }} timezone={directory.settings.timezone || "Asia/Manila"} />}
  </details>;
}

export function TaskHistoryDialog({ taskId, title, onClose }: { taskId: string; title: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { directory } = useWorkspaceData();
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className="task-dialog history-dialog" aria-labelledby="history-dialog-title" onCancel={onClose}>
    <div className="history-dialog-content"><header><div><h2 id="history-dialog-title">Task history</h2><p>{title}</p></div>
      <button type="button" className="icon-button" aria-label="Close task history" onClick={onClose}><X size={20} /></button></header>
      <ActivityFeed kind="history" query={{ taskId }} timezone={directory.settings.timezone || "Asia/Manila"} />
    </div>
  </dialog>;
}
