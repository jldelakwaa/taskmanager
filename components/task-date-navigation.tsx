"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { cn } from "@/lib/utils";

/** One date-navigation layout across Table, Board, Calendar and Daily. */
export function TaskDateNavigation({ value, today, unit = "month", label, previousLabel, nextLabel, onChange, onToday, actions, leading, controlsRow = false }: {
  value: string; today: string; unit?: "month" | "date"; label: string;
  previousLabel: string; nextLabel: string; onChange: (value: string) => void; onToday?: () => void; actions?: ReactNode; leading?: ReactNode; controlsRow?: boolean;
}) {
  function shift(delta: number) {
    const next = new Date((unit === "month" ? value.slice(0, 7) + "-01" : value) + "T12:00:00Z");
    if (unit === "month") next.setUTCMonth(next.getUTCMonth() + delta); else next.setUTCDate(next.getUTCDate() + delta);
    onChange(next.toISOString().slice(0, 10));
  }
  return <div className={cn("grid grid-cols-1 items-center gap-2", !controlsRow && "md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]")} role="group" aria-label={`${label} navigation`}>
    <div className={cn("flex flex-wrap items-center gap-2", !controlsRow && "md:col-span-3 md:col-start-1 md:row-start-1 md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]")}>
      <div className={cn("min-w-0", !controlsRow && "md:col-start-1")}>{leading}</div>
      <div className={cn("ml-auto flex flex-wrap items-center justify-end gap-2", !controlsRow && "md:col-start-3")}>
        {actions}
        <Button variant="outline" onClick={() => { onChange(unit === "month" ? today.slice(0, 7) + "-01" : today); onToday?.(); }}>Today</Button>
      </div>
    </div>
    <div className={cn("flex items-center justify-center gap-1", !controlsRow && "md:col-start-2 md:row-start-1")}>
      <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={previousLabel} title={previousLabel} onClick={() => shift(-1)}><ChevronLeft aria-hidden="true" /></Button>
      <Input type={unit} className="w-44 min-w-0" aria-label={label} value={unit === "month" ? value.slice(0, 7) : value} onChange={event => {
        const date = unit === "month" ? event.target.value + "-01" : event.target.value;
        if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date) onChange(date);
      }} />
      <Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label={nextLabel} title={nextLabel} onClick={() => shift(1)}><ChevronRight aria-hidden="true" /></Button>
    </div>
  </div>;
}
