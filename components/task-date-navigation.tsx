"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

/** One date-navigation layout across Table, Board, Calendar and Daily. */
export function TaskDateNavigation({ value, today, unit = "month", label, previousLabel, nextLabel, onChange, onToday, actions }: {
  value: string; today: string; unit?: "month" | "date"; label: string;
  previousLabel: string; nextLabel: string; onChange: (value: string) => void; onToday?: () => void; actions?: ReactNode;
}) {
  function shift(delta: number) {
    const next = new Date((unit === "month" ? value.slice(0, 7) + "-01" : value) + "T12:00:00Z");
    if (unit === "month") next.setUTCMonth(next.getUTCMonth() + delta); else next.setUTCDate(next.getUTCDate() + delta);
    onChange(next.toISOString().slice(0, 10));
  }
  return <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-1 gap-y-2" role="group" aria-label={`${label} navigation`}>
    <Button variant="outline" className="col-start-1 row-start-1 justify-self-start" onClick={() => { onChange(unit === "month" ? today.slice(0, 7) + "-01" : today); onToday?.(); }}>Today</Button>
    <div className="col-span-3 col-start-1 row-start-2 flex items-center justify-center gap-1 sm:col-span-1 sm:col-start-2 sm:row-start-1">
      <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={previousLabel} title={previousLabel} onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <Input type={unit} className="w-44 min-w-0" aria-label={label} value={unit === "month" ? value.slice(0, 7) : value} onChange={event => {
        const date = unit === "month" ? event.target.value + "-01" : event.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) onChange(date);
      }} />
      <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={nextLabel} title={nextLabel} onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
    </div>
    {actions && <div className="col-start-3 row-start-1 justify-self-end">{actions}</div>}
  </div>;
}
