"use client";

import { useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "./button";
import { Input } from "./input";
import { cn } from "@/lib/utils";

/** Searchable single selection; the native control keeps form serialization intact. */
export function SearchPicker({
  id,
  name,
  title,
  searchLabel,
  options,
  defaultValue = "",
  disabled,
  noneLabel = "None",
  closeLabel = "Close selection",
  emptyMessage = "No results found.",
  "aria-label": label,
  "aria-describedby": describedBy,
  icon,
  compact = false,
  allowClear = true,
  value: controlledValue,
  onValueChange,
  variant = "secondary",
}: {
  icon?: ReactNode;
  compact?: boolean;
  allowClear?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
  variant?: "secondary" | "outline" | "link";
  id?: string;
  name: string;
  title: string;
  searchLabel: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
  noneLabel?: string;
  closeLabel?: string;
  emptyMessage?: string;
}) {
  const [localValue, setLocalValue] = useState(defaultValue);
  const value = controlledValue ?? localValue;
  function setValue(next: string) {
    setLocalValue(next);
    onValueChange?.(next);
  }
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const choices = allowClear ? [{ value: "", label: noneLabel }, ...options] : options;
  const selectedLabel = choices.find((option) => option.value === value)?.label ?? noneLabel;
  const filtered = choices.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <select
        hidden
        name={name}
        value={value}
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
      >
        {choices.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Button
        id={id}
        type="button"
        variant={variant}
        disabled={disabled}
        aria-label={label}
        aria-describedby={describedBy}
        aria-description={selectedLabel}
        title={`${label || title}: ${selectedLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn(
          "h-9 w-full min-w-0 justify-start gap-1.5 rounded-full px-3 font-normal",
          compact && "h-8 px-2 has-[>svg]:px-2",
          variant === "outline" && "rounded-md",
          variant === "link" &&
            "h-auto w-fit max-w-full rounded-sm px-0 py-0 text-left whitespace-normal has-[>svg]:px-0",
        )}
        onClick={() => {
          setSearch("");
          setOpen(true);
        }}
      >
        {variant === "link" ? (
          <>
            <span className="min-w-0 wrap-anywhere">{selectedLabel}</span>
            <ChevronDown aria-hidden className="size-3.5 shrink-0" />
          </>
        ) : (
          <>
            {icon || <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            <span className="truncate">{selectedLabel}</span>
          </>
        )}
      </Button>
      {open && (
        <FormDialog title={title} closeLabel={closeLabel} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <Input
              autoFocus
              aria-label={searchLabel}
              placeholder={searchLabel}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className="max-h-72 space-y-1 overflow-y-auto" role="group" aria-label={title}>
              {filtered.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  variant="ghost"
                  aria-pressed={value === option.value}
                  className="h-auto min-h-10 w-full justify-between text-left whitespace-normal"
                  onClick={() => {
                    setValue(option.value);
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0 wrap-anywhere">{option.label}</span>
                  {value === option.value && <Check aria-hidden="true" className="shrink-0" />}
                </Button>
              ))}
              {!filtered.length && (
                <p className="py-4 text-center text-sm text-muted-foreground">{emptyMessage}</p>
              )}
            </div>
          </div>
        </FormDialog>
      )}
    </>
  );
}
