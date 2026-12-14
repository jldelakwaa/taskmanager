"use client";
import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { formatPeriod, parsePeriod } from "@/lib/period-picker";
import { Button } from "./button";
import { Input } from "./input";

/** Readable month names with keyboard entry and the browser's native chooser. */
export function PeriodPicker({ id, value, unit, label, onChange }: { id?: string; value: string; unit: "month" | "date"; label: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const native = useRef<HTMLInputElement>(null);
  function change(text: string) {
    const next = parsePeriod(text, unit);
    setDraft(next ? formatPeriod(next, unit) : text);
    if (next) onChange(next);
  }
  return <div className="relative w-52 min-w-0 shrink-0">
    <input ref={native} type={unit} value={value} aria-hidden="true" tabIndex={-1} className="pointer-events-none absolute inset-0 h-full w-full opacity-0" onChange={event => { const next = parsePeriod(event.target.value, unit); if (next) { setDraft(null); onChange(next); } }} />
    <Input id={id} type="text" aria-label={label} aria-description={`Enter ${unit === "month" ? "a month, such as December 2026" : "a date, such as December 14, 2026"}, or use the calendar button.`} autoComplete="off" spellCheck={false} value={draft ?? formatPeriod(value, unit)} data-period-value={value} className="bg-background pr-10 text-center" onFocus={event => event.currentTarget.select()} onChange={event => change(event.target.value)} onBlur={() => setDraft(null)} onKeyDown={event => { if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); setDraft(null); event.currentTarget.blur(); } }} />
    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Choose ${label.toLowerCase()}`} title={`Choose ${label.toLowerCase()}`} className="absolute top-1 right-1" onClick={() => { const field = native.current; if (!field) return; if (typeof field.showPicker === "function") field.showPicker(); else { field.focus({ preventScroll: true }); field.click(); } }}><CalendarDays aria-hidden="true" /></Button>
  </div>;
}
