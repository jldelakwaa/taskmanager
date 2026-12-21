"use client";

import { useRef, useState } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { DayPicker, type DateRange } from "react-day-picker";
import { clearFieldError, namedField } from "@/lib/form-validation";
import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const format = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const parse = (day: string) => (day ? new Date(day + "T12:00:00") : undefined);
function iso(day: Date) {
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, "0"),
    String(day.getDate()).padStart(2, "0"),
  ].join("-");
}

export function DateRangePicker({
  id,
  start,
  end,
  disabled,
  allowDeadline,
  required,
  onChange,
}: {
  id?: string;
  start: string;
  end: string;
  disabled?: boolean;
  allowDeadline?: boolean;
  required?: boolean;
  onChange: (from: string, to: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange>();
  const from = parse(start),
    to = parse(end);
  const label =
    from && to && start < end
      ? format.formatRange(from, to)
      : from
        ? format.format(from)
        : to
          ? "Until " + format.format(to)
          : "Choose dates";
  function commit(first?: Date, last = first) {
    const form = trigger.current?.form;
    if (form)
      for (const name of ["time", "endTime"]) {
        const field = namedField(form, name);
        if (field) clearFieldError(field);
      }
    onChange(first ? iso(first) : "", last ? iso(last) : "");
    setOpen(false);
  }
  return (
    <>
      <input type="hidden" name="date" value={start} disabled={disabled} />
      <input type="hidden" name="endDate" value={end} disabled={disabled} />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setRange(from ? { from, to: to || from } : undefined);
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            id={id}
            type="button"
            variant="outline"
            disabled={disabled}
            aria-description={required ? "Required. " + label : label}
            className="h-10 w-full min-w-0 justify-start gap-2 px-2 font-normal has-[>svg]:px-2"
          >
            <CalendarDays aria-hidden />
            <span className="truncate">{label}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label="Choose dates"
          className="w-fit max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-3"
        >
          <DayPicker
            mode="range"
            captionLayout="dropdown"
            startMonth={new Date(1900, 0)}
            endMonth={new Date(2199, 11)}
            required
            resetOnSelect
            autoFocus
            selected={range}
            modifiers={{ firstPick: range?.from && !range.to ? range.from : false }}
            modifiersClassNames={{
              firstPick:
                "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button:hover]:bg-primary [&>button:hover]:text-primary-foreground",
            }}
            defaultMonth={from || to}
            onSelect={(next) => {
              setRange(next);
              if (next.to) commit(next.from, next.to);
            }}
            components={{
              Chevron: ({ orientation }) =>
                orientation === "down" ? (
                  <ChevronDown className="size-3" />
                ) : orientation === "left" ? (
                  <ChevronLeft className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                ),
            }}
            classNames={{
              dropdowns: "flex gap-1",
              dropdown_root: "relative rounded-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring",
              dropdown: "absolute inset-0 size-full cursor-pointer opacity-0",
              caption_label: "flex items-center gap-1 px-1 py-1 text-sm",
              root: "relative text-sm",
              nav: "absolute inset-x-0 top-0 flex justify-between",
              button_previous: "size-8 rounded-md grid place-items-center hover:bg-muted",
              button_next: "size-8 rounded-md grid place-items-center hover:bg-muted",
              month_caption: "flex h-8 items-center justify-center font-medium",
              weekdays: "text-muted-foreground",
              weekday: "h-9 font-normal text-xs",
              day: "p-0 text-center",
              day_button:
                "size-[min(2.25rem,11vw)] rounded-md hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
              today: "font-bold underline underline-offset-4",
              range_start:
                "rounded-l-md bg-primary text-primary-foreground [&>button:hover]:bg-primary [&>button:hover]:text-primary-foreground",
              range_end:
                "rounded-r-md bg-primary text-primary-foreground [&>button:hover]:bg-primary [&>button:hover]:text-primary-foreground",
              range_middle: "bg-secondary text-secondary-foreground",
              outside: "opacity-50",
            }}
          />
          <div className="mt-2 flex flex-wrap justify-between border-t border-border pt-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => commit()}>
              Clear
            </Button>
            {allowDeadline && range?.from && !range.to && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="px-1 text-xs"
                onClick={() => commit(undefined, range.from)}
              >
                Due only
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!range?.from}
              onClick={() => commit(range?.from, range?.to)}
            >
              {range?.from && !range.to ? "Use this day" : "Apply"}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
