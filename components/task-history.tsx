"use client";
import { ContentLoading } from "./loading-state";
import { FormDialog } from "./form-dialog";
import { Button } from "./ui/button";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info, RefreshCw, Download, History } from "lucide-react";
import { workspaceRequest, WorkspaceRequestError } from "@/lib/workspace-client";
import type { ActivityPage, TaskActivity } from "@/lib/activity-types";
import { useWorkspaceData } from "./workspace-data";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Badge } from "./ui/badge";
import type { ReportPdfOptions } from "@/lib/report-pdf";

function localTimestamp(value: string, timezone: string) {
  return Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium", timeZone: timezone }).format(new Date(value)) : value;
}

export function ActivityFeed({ kind, query, timezone, onHistory, report, actionsHost }: {
  kind: "report" | "history"; query: Record<string, string>; timezone: string;
  onHistory?: (event: TaskActivity) => void;
  actionsHost?: HTMLElement | null; report?: Omit<ReportPdfOptions, "activity" | "groups">;
}) {
  const [data, setData] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [infoOpen, setInfoOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportController = useRef<AbortController | null>(null);
  useEffect(() => () => exportController.current?.abort(), []);
  const displayTimezone = data?.timezone || timezone;
  const params = new URLSearchParams({ ...query, limit: "50" }).toString();
  useEffect(() => {
    const controller = new AbortController();
    workspaceRequest<ActivityPage>(`/${kind}?${params}`, "GET", undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(cause => {
      if (!controller.signal.aborted) {setError(cause instanceof Error ? cause.message : "Unable to load activity.");if(cause instanceof WorkspaceRequestError && [401,403].includes(cause.status))setData(null);}
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, params, retry]);

  function reload() { setError(""); setLoading(true); setRetry(value => value + 1); }
  async function exportPdf() {
    if (!report || exporting) return;
    const controller = new AbortController(); exportController.current = controller;
    setExporting(true); setError("");
    try {
      const base = new URLSearchParams({ ...query, limit: "100" });
      const items: TaskActivity[] = []; const cursors = new Set<string>();
      let cursor = "", first: ActivityPage | undefined;
      do {
        const result = await workspaceRequest<ActivityPage>(`/report?${base}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, "GET", undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]));
        first ??= result; items.push(...result.items); cursor = result.nextCursor || "";
        if (cursor && cursors.has(cursor)) throw new Error("The report could not be fully loaded. Please retry.");
        cursors.add(cursor);
      } while (cursor);
      const { buildReportPdf } = await import("@/lib/report-pdf");
      const doc = await buildReportPdf({ ...report, timezone: first?.timezone || timezone, activity: { ...first!, items, nextCursor: null } });
      if (!controller.signal.aborted) doc.save(`activity-report-${report.date}.pdf`);
    } catch { if (!controller.signal.aborted) setError("Could not export the complete report. Please try again."); }
    finally { if (!controller.signal.aborted) setExporting(false); }
  }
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
  const actions: ReactNode = <div className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
      {report && <Button variant="ghost" size="icon" aria-label="Download report PDF" title="Download report PDF" pending={exporting} disabled={loading || exporting || !data} onClick={() => void exportPdf()}><Download aria-hidden="true" /></Button>}
      <Button type="button" variant="ghost" size="icon" aria-label="Activity information" title="Activity information" onClick={() => setInfoOpen(true)}><Info aria-hidden="true" /></Button>
      <Button type="button" variant="ghost" size="icon" aria-label={kind === "report" ? "Refresh report" : "Refresh activity"} title={kind === "report" ? "Refresh report" : "Refresh activity"} disabled={loading || exporting} onClick={reload}><RefreshCw aria-hidden="true" className={loading ? "motion-safe:animate-spin" : ""} /></Button>
    </div>;
  return <section className="min-w-0 space-y-4 text-sm text-foreground" aria-label={kind === "report" ? "Daily activity" : "Task history events"} aria-busy={loading}>
    {actionsHost ? createPortal(actions,actionsHost) : <div className="flex justify-end">{actions}</div>}
    {data?.summary && <>
      <div className="activity-summary grid grid-cols-3 gap-2 sm:gap-3" aria-label="Activity summary">
        {([ ["Tasks updated", data.summary.tasks], ["Completed", data.summary.completed], ["Started", data.summary.started] ] as const).map(([label, value]) =>
          <div className="grid gap-2 rounded-lg border border-border bg-secondary/40 p-3 sm:p-4" key={label}><span className="text-xs text-muted-foreground">{label}</span><strong className={`text-2xl tabular-nums ${label === "Completed" ? "text-status-success" : "text-primary"}`}>{value}</strong></div>)}
      </div>
      <div className="flex flex-wrap gap-2"><Badge variant="hold">On hold: {data.summary.on_hold}</Badge><Badge variant="secondary">Reopened: {data.summary.reopened}</Badge><Badge variant="outline">Recorded changes: {data.summary.events}</Badge></div>
    </>}
    {error && <div role="alert" className="space-y-3 rounded-lg border border-destructive/30 p-4 text-destructive">{error} <Button type="button" variant="outline" onClick={reload} disabled={loading}>Retry activity</Button></div>}
    {loading && !data && <ContentLoading label="Loading activity…" />}
    {data && !data.items.length && <div className="py-8 text-center"><h3 className="font-medium">No recorded activity</h3></div>}
    {kind === "report" && data?.items.length ? <div className="overflow-hidden rounded-xl border border-border"><Table containerProps={{role:"region","aria-label":"Activity report table",tabIndex:0}} className="min-w-[720px]">
      <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Task / Project</TableHead><TableHead>Changed by</TableHead><TableHead>Action</TableHead><TableHead className="text-right">History</TableHead></TableRow></TableHeader>
      <TableBody>{data.items.map(event => <TableRow key={event.id} className="activity-event" data-event-id={event.id}>
        <TableCell className="align-top text-xs whitespace-nowrap"><time dateTime={event.at}>{new Intl.DateTimeFormat("en-PH", {timeZone:displayTimezone,timeStyle:"short"}).format(new Date(event.at))}</time></TableCell>
        <TableCell className="max-w-96 align-top whitespace-normal"><strong className="font-medium wrap-anywhere">{event.title}</strong><p className="mt-1 text-xs text-muted-foreground wrap-anywhere">{event.projectName}</p>{event.changes.length ? <details className="mt-1"><summary className="cursor-pointer py-1 text-xs text-primary">View changes ({event.changes.length})</summary><dl className="space-y-2 py-2">{event.changes.map(change => <div key={change.field}><dt className="text-xs font-medium">{change.label}</dt><dd className="max-h-50 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground wrap-anywhere">{change.before === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.before,displayTimezone) : change.before} → {change.after === null ? "Not set" : change.kind === "timestamp" ? localTimestamp(change.after,displayTimezone) : change.after}</dd></div>)}</dl></details> : null}</TableCell>
        <TableCell className="max-w-40 align-top whitespace-normal wrap-anywhere">{event.actorName}</TableCell>
        <TableCell className="align-top"><Badge variant={event.action === "Completed" ? "done" : event.action === "Started" ? "progress" : event.action === "Put on hold" ? "hold" : "secondary"}>{event.action}</Badge><p className="mt-1 text-xs text-muted-foreground">{event.status}</p></TableCell>
        <TableCell className="text-right align-top">{onHistory && <Button variant="ghost" size="icon" aria-label="View task history" title="View task history" onClick={() => onHistory(event)}><History aria-hidden="true" /></Button>}</TableCell>
      </TableRow>)}</TableBody>
    </Table><p className="px-3 py-2 text-xs text-muted-foreground sm:hidden">Scroll sideways for report details.</p></div> : null}
    {kind === "history" && <ol className="grid list-none gap-3">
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
    </ol>}
    {infoOpen && <FormDialog title="Activity information" closeLabel="Close activity information" onClose={() => setInfoOpen(false)}>
      <p className="text-sm text-muted-foreground">Times use {displayTimezone}. Newest changes appear first.</p>
      <p className="text-sm leading-relaxed text-muted-foreground">Counts include each task’s initial status. A task can appear in several status counts; every completion and reopening stays in the log.</p>
    </FormDialog>}
    {data?.nextCursor && <Button type="button" variant="outline" disabled={loading} onClick={() => void more()}>{loading ? "Loading…" : "Load more activity"}</Button>}
  </section>;
}

export function TaskHistoryDialog({ taskId, title, onClose }: { taskId: string; title: string; onClose: () => void }) {
  const { directory } = useWorkspaceData();
  return <FormDialog title="Task history" closeLabel="Close task history" onClose={onClose} className="sm:max-w-3xl">
    <p className="text-sm text-muted-foreground wrap-anywhere">{title}</p>
    <ActivityFeed kind="history" query={{ taskId }} timezone={directory.settings.timezone || "Asia/Manila"} />
  </FormDialog>;
}
