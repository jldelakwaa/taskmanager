"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { PeriodPicker } from "./ui/period-picker";

/** One date-navigation layout across Table, Board, Calendar and Daily. */
export function TaskDateNavigation({ value, today, unit = "month", label, previousLabel, nextLabel, onChange, onToday, actions, leading, beforeToday }: {
  value: string; today: string; unit?: "month" | "date"; label: string;
  previousLabel: string; nextLabel: string; onChange: (value: string) => void; onToday?: () => void; actions?: ReactNode; leading?: ReactNode; beforeToday?: ReactNode;
}) {
  function shift(delta: number) {
    const next = new Date((unit === "month" ? value.slice(0, 7) + "-01" : value) + "T12:00:00Z");
    if (unit === "month") next.setUTCMonth(next.getUTCMonth() + delta); else next.setUTCDate(next.getUTCDate() + delta);
    onChange(next.toISOString().slice(0, 10));
  }
  return <div className="grid grid-cols-1 items-start gap-2 md:grid-cols-[minmax(0,1fr)_18rem_minmax(0,1fr)]" role="group" aria-label={`${label} navigation`}>
    <div className="row-start-2 flex flex-wrap items-center gap-2 md:contents">
      <div className="flex min-h-10 min-w-0 items-center md:col-start-1 md:row-start-1">{leading}</div>
      <div className="ml-auto flex min-h-10 min-w-0 flex-wrap items-center justify-end gap-2 md:col-start-3 md:row-start-1">
        {actions}
        {beforeToday}
        <Button variant="outline" onClick={() => { onChange(unit === "month" ? today.slice(0, 7) + "-01" : today); onToday?.(); }}>Today</Button>
      </div>
    </div>
    <div data-slot="task-date-controls" className="row-start-1 mx-auto flex h-10 w-72 max-w-full shrink-0 items-center justify-center gap-1 md:col-start-2 md:row-start-1">
      <Button variant="ghost" size="icon" aria-label={previousLabel} title={previousLabel} onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <PeriodPicker unit={unit} label={label} value={unit === "month" ? value.slice(0, 7) : value} onChange={next => {
        const date = unit === "month" ? next + "-01" : next;
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) onChange(date);
      }} />
      <Button variant="ghost" size="icon" aria-label={nextLabel} title={nextLabel} onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
    </div>
  </div>;
}
