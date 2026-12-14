"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { workspaceRequest } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Checkbox } from "./ui/checkbox";

type Notice = { id: string; task_id: string; title: string; kind: "assigned" | "rescheduled" | "due"; read_at: string | null; created_at: string; all_day_date: string | null; scheduled_start: string | null; due_date: string | null };
type Inbox = { items: Notice[]; unread: number; nextCursor: string | null; preferences: { enabled: boolean; due_reminders: boolean } };
const messages = { assigned: "Assigned to you", rescheduled: "Schedule changed", due: "Due soon" };

export function NotificationInbox() {
  const { directory, notificationUnread } = useWorkspaceData();
  const router = useRouter();
  const [open,setOpen] = useState(false),[page,setPage] = useState<Inbox | null>(null),[unread,setUnread] = useState(notificationUnread),[loading,setLoading] = useState(false),[busy,setBusy] = useState(false),[error,setError] = useState("");
  const [enabled,setEnabled] = useState(true),[due,setDue] = useState(false),[notice,setNotice] = useState("");
  const polling = useRef(false);
  useEffect(() => {
    let active=true;
    const check = async () => {
      if (document.visibilityState !== "visible" || polling.current) return;
      polling.current=true;
      try { const data=await workspaceRequest<Inbox>("/notifications?limit=1");if(active) setUnread(data.unread); } catch { /* Retry on focus or the next check; the inbox exposes errors on demand. */ }
      finally {polling.current=false;}
    };
    const timer=setInterval(() => void check(),60000);window.addEventListener("focus",check);
    return () => {active=false;clearInterval(timer);window.removeEventListener("focus",check);};
  },[directory.settings.companyId]);
  async function load(cursor?: string) {
    setLoading(true);setError("");
    try {
      const data=await workspaceRequest<Inbox>(`/notifications${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
      setPage(current => ({...data,items:cursor ? [...(current?.items || []),...data.items] : data.items}));setUnread(data.unread);
      if(!cursor) {setEnabled(data.preferences.enabled);setDue(data.preferences.due_reminders);}
    } catch(cause) {setError(cause instanceof Error ? cause.message : "Could not load notifications.");}
    finally {setLoading(false);}
  }
  async function update(body: object, id?: string) {
    if(busy) return false;
    setBusy(true);setError("");setNotice("");
    try {await workspaceRequest(`/notifications${id ? `/${id}` : ""}`,"PATCH",body);return true;}
    catch(cause) {setError(cause instanceof Error ? cause.message : "Could not save notifications.");return false;}
    finally {setBusy(false);}
  }
  async function view(item: Notice) {
    if(!item.read_at && !await update({read:true},item.id)) return;
    if(!item.read_at) setUnread(count => Math.max(0,count-1));
    const month=item.all_day_date?.slice(0,7) || (item.scheduled_start ? new Intl.DateTimeFormat("en-CA",{timeZone:directory.settings.timezone || "Asia/Manila",year:"numeric",month:"2-digit"}).format(new Date(item.scheduled_start)) : item.due_date?.slice(0,7));
    setOpen(false);router.push(`/tasks?view=calendar&task=${encodeURIComponent(item.task_id)}${month ? `&month=${encodeURIComponent(month)}` : ""}`);
  }
  return <>
    <Button type="button" variant="ghost" size="icon" className="relative" aria-label="Notifications" title="Notifications" aria-description={`${unread} unread notifications`} onClick={() => {setOpen(true);setNotice("");void load();}}><Bell aria-hidden="true" />{unread>0 && <Badge variant="destructive" aria-hidden="true" className="absolute -top-0.5 -right-1 min-w-4 px-1 py-0 text-[10px]">{unread>99 ? "99+" : unread}</Badge>}</Button>
    {open && <FormDialog title="Notifications" closeLabel="Close notifications" busy={busy} onClose={() => setOpen(false)} className="sm:max-w-lg">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2"><span role="status" className="text-xs text-muted-foreground">{loading ? "Loading…" : `${unread} unread`}</span><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label="Refresh notifications" title="Refresh notifications" disabled={loading || busy} onClick={() => void load()}><RefreshCw aria-hidden="true" /></Button><Button variant="ghost" size="icon" aria-label="Mark all as read" title="Mark all as read" disabled={loading || busy || !unread} onClick={async () => {if(await update({readAll:true})) {setUnread(0);setPage(current => current ? {...current,items:current.items.map(item => ({...item,read_at:new Date().toISOString()}))} : current);}}}><CheckCheck aria-hidden="true" /></Button></div></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-status-success">{notice}</p>}
        {!loading && !error && !page?.items.length && <p className="py-6 text-center text-sm text-muted-foreground">No notifications.</p>}
        <div className="divide-y divide-border">{page?.items.map(item => <Button key={item.id} variant="ghost" className="h-auto min-h-16 w-full justify-start gap-3 px-2 py-3 text-left whitespace-normal" disabled={busy} onClick={() => void view(item)}><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${item.read_at ? "bg-transparent" : "bg-primary"}`} /><span className="min-w-0 space-y-1"><span className="block text-xs text-muted-foreground">{messages[item.kind]}</span><span className="block text-sm font-medium wrap-anywhere">{item.title}</span><span className="block text-xs text-muted-foreground">{new Intl.DateTimeFormat("en-PH",{timeZone:directory.settings.timezone || "Asia/Manila",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(item.created_at))}</span></span></Button>)}</div>
        {page?.nextCursor && <Button variant="outline" disabled={loading || busy} onClick={() => void load(page.nextCursor!)}>Load more</Button>}
      </div>
      <FormDialogFooter><div className="flex w-full flex-wrap items-center justify-between gap-3"><div className="space-y-2"><label className="flex items-center gap-2 text-xs"><Checkbox checked={enabled} disabled={loading || busy} onChange={event => setEnabled(event.target.checked)} />New task alerts</label><label className="flex items-center gap-2 text-xs"><Checkbox checked={due} disabled={!enabled || loading || busy} onChange={event => setDue(event.target.checked)} />Due today or tomorrow</label></div><Button disabled={loading || busy || !page} pending={busy} onClick={async () => {if(await update({enabled,dueReminders:due})) setNotice("Preferences saved.");}}>Save</Button></div></FormDialogFooter>
    </FormDialog>}
  </>;
}
