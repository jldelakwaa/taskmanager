"use client";

import { useState, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";
import type { Resource, Selection } from "@/lib/dispatch";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

type CardProps = {
  label: string;
  selected: (Selection & { role?: string })[];
  busy?: Set<string> | null;
  children?: ReactNode;
};

export function AssignmentCard({ label, selected, busy, children }: CardProps) {
  return (
    <section
      aria-label={label}
      className="min-w-0 rounded-lg border border-border bg-card text-card-foreground"
    >
      <div className="flex min-h-10 items-center justify-between gap-1 rounded-t-lg border-b border-border bg-muted/60 pl-3 pr-1">
        <h4 className="text-sm font-medium">{label}</h4>
        {children}
      </div>
      {selected.length > 0 ? (
        <ul className="list-disc space-y-1.5 py-3 pl-7 pr-2 text-sm leading-5 marker:text-primary">
          {selected.map((item) => (
            <li key={item.id} className="wrap-anywhere">
              {item.name}
              {item.role && <span className="text-xs text-muted-foreground"> · {item.role}</span>}
              {busy?.has(item.id) && (
                <Badge className="ml-1" variant="hold">
                  Busy
                </Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="p-3 text-xs text-muted-foreground">None selected</p>
      )}
    </section>
  );
}

type Props = {
  label: string;
  items: Resource[];
  selected: CardProps["selected"];
  busy: Set<string> | null;
  reasons: Map<string,string>;
  disabled: boolean;
  onChange: (rows: Selection[]) => void;
};

export function DispatchPicker({ label, items, selected, busy, reasons, disabled, onChange }: Props) {
  const [draft, setDraft] = useState<Selection[] | null>(null);
  const [query, setQuery] = useState("");
  const title = "Choose " + label.toLowerCase();
  const search = "Search " + label.toLowerCase();
  const missing = selected.filter((s) => !items.some((r) => r.id === s.id));
  const rows = items.map((r) => ({
    id: r.id,
    name: [r.name, r.details.plate].filter(Boolean).join(" · "),
    info: [r.details.position, r.details.skills, r.details.type].filter(Boolean).join(" · "),
    unavailable: busy?.has(r.id) ? "Busy" : "",
  }));
  const matches = [...missing.map((s) => ({ ...s, info: "", unavailable: "Unavailable" })), ...rows].filter(
    (row) => (row.name + " " + row.info).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <AssignmentCard label={label} selected={selected} busy={busy}>
        <Button
          type="button"
          aria-label={title}
          title={title}
          aria-haspopup="dialog"
          aria-expanded={!!draft}
          disabled={disabled}
          variant="ghost"
          size="icon"
          className="text-primary"
          onClick={() => {
            setQuery("");
            setDraft(selected);
          }}
        >
          {selected.length ? <Pencil aria-hidden /> : <Plus aria-hidden />}
        </Button>
      </AssignmentCard>
      {draft && (
        <FormDialog
          title={title}
          closeLabel={"Close " + label.toLowerCase() + " picker"}
          onClose={() => setDraft(null)}
        >
          <div className="space-y-3">
            <Input
              autoFocus
              type="search"
              placeholder={search}
              aria-label={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="max-h-72 divide-y divide-border overflow-y-auto" role="group" aria-label={label}>
              {matches.map((row) => {
                const checked = draft.some((item) => item.id === row.id);
                return (
                  <label
                    key={row.id}
                    className="flex min-h-11 items-center gap-3 p-2 text-sm hover:bg-muted has-disabled:opacity-60"
                  >
                    <Checkbox
                      checked={checked}
                      aria-label={row.name}
                      disabled={!checked && (!!row.unavailable || draft.length >= 50)}
                      onChange={(e) =>
                        setDraft(
                          e.target.checked
                            ? [...draft, { id: row.id, name: row.name }]
                            : draft.filter((item) => item.id !== row.id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {row.name}
                      {reasons.has(row.id) && <span className="block text-xs text-destructive">{reasons.get(row.id)}</span>}
                      {row.info && <span className="block text-xs text-muted-foreground">{row.info}</span>}
                    </span>
                    {row.unavailable && <Badge variant="hold">{row.unavailable}</Badge>}
                  </label>
                );
              })}
              {!matches.length && (
                <p className="py-4 text-sm text-muted-foreground">No matching {label.toLowerCase()}.</p>
              )}
            </div>
          </div>
          <FormDialogFooter spread controlsClassName="items-center">
            <span className="text-sm text-muted-foreground" role="status">
              {draft.length} of 50 selected
            </span>
            <Button
              type="button"
              onClick={() => {
                onChange(draft);
                setDraft(null);
              }}
            >
              Apply
            </Button>
          </FormDialogFooter>
        </FormDialog>
      )}
    </>
  );
}
