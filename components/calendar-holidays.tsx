"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { officialHolidays, HOLIDAY_LABELS, type Holiday, type HolidayCalendar } from "@/lib/ph-holidays.mjs";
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

export function HolidayStatus({ loading, stale, checked, covered, onRefresh }: { loading: boolean; stale: boolean; checked?: string; covered: boolean; onRefresh: () => void }) {
  return <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-xs">
    <div className="flex items-start justify-between gap-3">
      <p role="status" className="leading-relaxed text-muted-foreground">{loading ? "Checking Philippine holidays…" : stale ? "Some holiday sources are unavailable. Showing available dates; check the sources for changes." : !covered ? "No published holiday dates are available for this year." : `Philippine holidays · Auto-check every 15 minutes${checked ? " · Checked " + new Intl.DateTimeFormat("en-PH", { timeStyle: "short", timeZone: "Asia/Manila" }).format(new Date(checked)) + " (PH)" : ""}`}</p>
      <Button type="button" variant="ghost" size="icon" aria-label="Refresh Philippine holidays" title="Refresh Philippine holidays" disabled={loading} onClick={onRefresh}><RefreshCw className={loading ? "motion-safe:animate-spin" : ""} aria-hidden="true" /></Button>
    </div>
    <details className="space-y-3"><summary className="cursor-pointer py-1 font-medium">Holiday types and sources</summary>
    <div className="flex flex-wrap gap-2" aria-label="Holiday legend">{Object.entries(HOLIDAY_LABELS).map(([kind, label]) => <Badge key={kind} variant="outline" className={holidayClasses[kind as Holiday["kind"]]}>{label}</Badge>)}</div>
    <p className="leading-relaxed text-muted-foreground">Local dates apply only to the named areas. Tentative dates may change. Select a holiday to view its source. Sources: <a className="text-primary underline" href="https://www.officeholidays.com/countries/philippines" target="_blank" rel="noopener noreferrer">Office Holidays</a>, <a className="text-primary underline" href="https://calendar.google.com/calendar/embed?src=en.philippines%23holiday%40group.v.calendar.google.com" target="_blank" rel="noopener noreferrer">Google Calendar</a>, and linked proclamations.</p>
    </details>
  </div>;
}

export function HolidayLabel({ holiday }: { holiday: Holiday }) {
  const detail = `${HOLIDAY_LABELS[holiday.kind]} · ${holiday.scope}${holiday.tentative ? " · Tentative" : ""}`;
  return <Badge variant="outline" asChild className={`block w-full min-w-0 overflow-visible rounded-md text-left whitespace-normal px-2 py-1 text-xs leading-relaxed wrap-anywhere ${holidayClasses[holiday.kind]}`}>
    <a href={holiday.source} target="_blank" rel="noopener noreferrer" title={`${holiday.name} — ${detail}`} aria-label={`${holiday.name} — ${detail}`}><span className="block font-medium">{holiday.name}</span><span className="block font-normal">{HOLIDAY_LABELS[holiday.kind]}{holiday.kind === "local" || holiday.kind === "other" ? ` · ${holiday.scope}` : ""}{holiday.tentative ? " · Tentative" : ""}</span></a>
  </Badge>;
}
