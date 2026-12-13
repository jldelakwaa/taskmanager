"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, Info, RefreshCw } from "lucide-react";
import { officialHolidays, HOLIDAY_LABELS, type Holiday, type HolidayCalendar } from "@/lib/ph-holidays.mjs";
import { cn } from "@/lib/utils";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

const cache = new Map<number, { data: HolidayCalendar; received: number }>();
const pending = new Map<number, Promise<HolidayCalendar>>();
const MAX_AGE = 15 * 60 * 1000;
const holidayClasses = {
  regular: "border-destructive/30 bg-destructive/10 text-destructive",
  special: "border-holiday-special/30 bg-holiday-special/10 text-holiday-special",
  working: "border-primary/30 bg-primary/10 text-primary",
  local: "border-holiday-local/30 bg-holiday-local/10 text-holiday-local",
  other: "border-holiday-local/30 bg-holiday-local/10 text-holiday-local",
  observance: "border-border bg-muted/50 text-muted-foreground",
};

async function requestYear(year: number, force: boolean): Promise<HolidayCalendar> {
  const saved = cache.get(year);
  if (!force && saved && Date.now() - saved.received < (saved.data.stale ? 5 * 60 * 1000 : MAX_AGE)) return saved.data;
  const existing = pending.get(year);
  if (existing) return existing;
  const request = (async () => {
    const response = await fetch(`/api/holidays?year=${year}${force ? "&refresh=1" : ""}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Holiday dates unavailable");
    let data: HolidayCalendar = await response.json();
    if (data.year !== year || !Array.isArray(data.holidays)) throw new Error("Invalid holiday dates");
    if (data.stale && !data.liveSources?.length && saved) data = { ...data, holidays: saved.data.holidays, checkedAt: saved.data.checkedAt };
    cache.set(year, { data, received: Date.now() });
    return data;
  })();
  pending.set(year, request);
  try { return await request; } finally { if (pending.get(year) === request) pending.delete(year); }
}

export function usePhilippineHolidays(yearKey: string, enabled = true) {
  const [state, setState] = useState<{ key: string; loading: boolean; failed: boolean; data: HolidayCalendar[] }>({ key: yearKey, loading: true, failed: false, data: [] });
  const [refreshId, setRefreshId] = useState(0);
  const refreshRequested = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const years = yearKey.split(",").map(Number).filter(year => year >= 2000 && year <= 2100);
    const load = async (force = false) => {
      const results = await Promise.allSettled(years.map(year => requestYear(year, force)));
      if (!active) return;
      setState({ key: yearKey, loading: false, failed: results.some(result => result.status === "rejected"), data: results.flatMap(result => result.status === "fulfilled" ? [result.value] : []) });
    };
    const force = refreshRequested.current;
    refreshRequested.current = false;
    void load(force);
    const check = () => {
      if (document.visibilityState !== "visible") return;
      if (years.some(year => !cache.has(year) || Date.now() - cache.get(year)!.received >= (cache.get(year)!.data.stale ? 5 * 60 * 1000 : MAX_AGE))) { setState(previous => ({ ...previous, key: yearKey, loading: true })); void load(); }
    };
    const timer = window.setInterval(check, 60000);
    window.addEventListener("focus", check);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", check); };
  }, [yearKey, refreshId, enabled]);
  const years = yearKey.split(",").map(Number);
  const data = state.key === yearKey ? state.data : [];
  const selected = years.map(year => data.find(item => item.year === year) || cache.get(year)?.data);
  const holidays: Holiday[] = years.flatMap((year, index) => selected[index]?.holidays ?? officialHolidays(year));
  const checked = selected.flatMap(item => item?.checkedAt ? [item.checkedAt] : []).sort()[0];
  return {
    holidays,
    loading: state.key !== yearKey || state.loading,
    stale: state.key === yearKey && (state.failed || selected.some(item => item?.stale)),
    covered: holidays.length > 0,
    checked,
    refresh: () => { refreshRequested.current = true; setState(previous => ({ ...previous, key: yearKey, loading: true })); setRefreshId(value => value + 1); },
  };
}

export function HolidayStatus({ loading, stale, covered, onRefresh }: { loading: boolean; stale: boolean; covered: boolean; onRefresh: () => void }) {
  const [infoOpen, setInfoOpen] = useState(false);
  return <div className="flex flex-wrap items-center gap-1">
    <span role="status" className="sr-only">{loading ? "Checking holidays" : "Holidays updated"}</span>
    <Button type="button" variant="ghost" size="icon" aria-label="Refresh Philippine holidays" title="Refresh Philippine holidays" disabled={loading} onClick={onRefresh}><RefreshCw className={loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" /></Button>
    <Button type="button" variant="ghost" size="icon" aria-label="Holiday types and sources" title="Holiday types and sources" onClick={() => setInfoOpen(true)}><Info aria-hidden="true" /></Button>
    {!loading && (stale || !covered) && <p role="status" className="basis-full max-w-sm text-xs text-muted-foreground">{stale ? "Some holiday sources are unavailable. Showing available dates." : "No published holiday dates are available for this year."}</p>}
    {infoOpen && <FormDialog title="Holiday types and sources" closeLabel="Close holiday information" onClose={() => setInfoOpen(false)}>
      <div className="flex flex-wrap gap-2" aria-label="Holiday legend">{Object.entries(HOLIDAY_LABELS).map(([kind, label]) => <Badge key={kind} variant="outline" className={holidayClasses[kind as Holiday["kind"]]}>{label}</Badge>)}</div>
      <p className="text-sm leading-relaxed text-muted-foreground">Local dates apply only to the named areas. Tentative dates may change. Select a holiday to view its source.</p>
      <p className="text-sm leading-relaxed text-muted-foreground">Sources: <a className="text-primary underline" href="https://www.officeholidays.com/countries/philippines" target="_blank" rel="noopener noreferrer">Office Holidays</a>, <a className="text-primary underline" href="https://calendar.google.com/calendar/embed?src=en.philippines%23holiday%40group.v.calendar.google.com" target="_blank" rel="noopener noreferrer">Google Calendar</a>, and linked proclamations.</p>
      <FormDialogFooter></FormDialogFooter>
    </FormDialog>}
  </div>;
}

/** Only confirmed nationwide non-working holidays tint a whole day. */
export function calendarDayClasses(date: string, holidays: Holiday[]) {
  const sunday = new Date(date + "T12:00:00Z").getUTCDay() === 0;
  const nonworking = holidays.filter(holiday => !holiday.tentative && holiday.scope === "Nationwide");
  if (nonworking.some(holiday => holiday.kind === "regular")) return sunday ? "bg-calendar-regular-sunday border-t-destructive" : "bg-calendar-regular";
  if (nonworking.some(holiday => holiday.kind === "special")) return sunday ? "bg-calendar-special-sunday border-t-holiday-special" : "bg-calendar-special";
  return sunday ? "bg-calendar-sunday" : "";
}

/** One line beside the date; full details remain available to touch and keyboard users. */
export function HolidaySummary({ date, holidays }: { date: string; holidays: Holiday[] }) {
  const [open, setOpen] = useState(false);
  if (!holidays.length) return null;
  const order = { regular: 0, special: 1, working: 2, local: 3, other: 4, observance: 5 };
  const sorted = [...holidays].sort((a, b) => order[a.kind] - order[b.kind]);
  const first = sorted[0];
  const description = sorted.map(holiday => `${holiday.name} — ${HOLIDAY_LABELS[holiday.kind]} · ${holiday.scope}${holiday.tentative ? " · Tentative" : ""}`).join("; ");
  const dateLabel = new Intl.DateTimeFormat("en-PH", { year: "numeric", month: "short", day: "numeric" }).format(new Date(date + "T12:00:00"));
  return <>
    <Button type="button" variant="ghost" className={cn("h-6 min-w-0 flex-1 justify-start gap-0.5 overflow-hidden px-0.5 text-left text-xs", first.kind === "regular" ? "text-destructive" : first.kind === "special" ? "text-holiday-special" : first.kind === "working" ? "text-primary" : first.kind === "local" || first.kind === "other" ? "text-holiday-local" : "text-muted-foreground")} aria-label={`View holidays for ${date}: ${description}`} title={description} onClick={() => setOpen(true)}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full sm:hidden ${first.kind === "regular" ? "bg-destructive" : "bg-holiday-special"}`} /><span className="hidden truncate sm:inline">{first.name}</span>{sorted.length > 1 && <Badge variant="outline" className="hidden shrink-0 px-1 sm:inline-flex">+{sorted.length - 1}</Badge>}
    </Button>
    {open && <FormDialog title={`Holidays · ${dateLabel}`} closeLabel="Close holiday details" onClose={() => setOpen(false)}>
      <ul className="space-y-4">{sorted.map(holiday => <li key={holiday.id} className="space-y-2 border-b border-border pb-4 last:border-0 last:pb-0">
        <h3 className="font-semibold wrap-anywhere">{holiday.name}</h3>
        <Badge variant="outline" className={holidayClasses[holiday.kind]}>{HOLIDAY_LABELS[holiday.kind]}</Badge>
        <p className="text-sm text-muted-foreground wrap-anywhere">{holiday.scope}{holiday.tentative ? " · Tentative; date may change" : ""}</p>
        <Button variant="link" className="px-0" asChild><a href={holiday.source} target="_blank" rel="noopener noreferrer" aria-label={`View source for ${holiday.name}`}>View source<ExternalLink aria-hidden="true" /></a></Button>
      </li>)}</ul>
      <FormDialogFooter></FormDialogFooter>
    </FormDialog>}
  </>;
}
