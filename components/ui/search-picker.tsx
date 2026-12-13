"use client";

import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "./button";
import { Input } from "./input";

/** Searchable single selection; the native control keeps form serialization intact. */
export function SearchPicker({ id, name, title, searchLabel, options, defaultValue = "", disabled, noneLabel = "None", closeLabel = "Close selection", emptyMessage = "No results found.", "aria-label": label, "aria-describedby": describedBy }: {
  id?: string; name: string; title: string; searchLabel: string;
  options: { value: string; label: string }[]; defaultValue?: string; disabled?: boolean;
  "aria-describedby"?: string; "aria-label"?: string; noneLabel?: string; closeLabel?: string; emptyMessage?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const choices = [{ value: "", label: noneLabel }, ...options];
  const filtered = choices.filter(option => option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  return <>
    <select hidden name={name} value={value} disabled={disabled} onChange={event => setValue(event.target.value)}>
      {choices.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <Button id={id} type="button" variant="outline" disabled={disabled} aria-label={label} aria-describedby={describedBy} aria-haspopup="dialog" aria-expanded={open} className="h-10 w-full min-w-0 justify-between font-normal" onClick={() => { setSearch(""); setOpen(true); }}>
      <span className="truncate">{choices.find(option => option.value === value)?.label ?? noneLabel}</span><ChevronDown className="shrink-0 text-muted-foreground" aria-hidden="true" />
    </Button>
    {open && <FormDialog title={title} closeLabel={closeLabel} onClose={() => setOpen(false)}>
      <div className="space-y-4">
        <Input autoFocus aria-label={searchLabel} placeholder={searchLabel} value={search} onChange={event => setSearch(event.target.value)} />
        <div className="max-h-72 space-y-1 overflow-y-auto" role="group" aria-label={title}>
          {filtered.map(option => <Button key={option.value} type="button" variant="ghost" aria-pressed={value === option.value} className="h-auto min-h-10 w-full justify-between text-left whitespace-normal" onClick={() => { setValue(option.value); setOpen(false); }}>
            <span className="min-w-0 wrap-anywhere">{option.label}</span>{value === option.value && <Check aria-hidden="true" className="shrink-0" />}
          </Button>)}
          {!filtered.length && <p className="py-4 text-center text-sm text-muted-foreground">{emptyMessage}</p>}
        </div>
      </div>
    </FormDialog>}
  </>;
}
