"use client";

import { useId, useState } from "react";
import { LoaderCircle, Plus } from "lucide-react";
import type { Resource } from "@/lib/dispatch";
import { ResourceDialog } from "./dispatch-directory";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { SearchPicker } from "./ui/search-picker";

export function ClientPicker({
  inline = false,
  loading = false,
  clients,
  clientId,
  clientName,
  disabled,
  onSelect,
  reload,
}: {
  inline?: boolean;
  loading?: boolean;
  clients: Resource[];
  clientId?: string;
  clientName: string;
  disabled?: boolean;
  onSelect: (client?: Resource) => void;
  reload: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const id = useId();
  // Keep the original name visible for older records without a directory link.
  const value = clientId || (clientName ? "previous" : "");
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const client of clients) {
    const key = client.name.trim().toLowerCase();
    if (names.has(key)) duplicates.add(key);
    names.add(key);
  }
  const options = clients.map((c) => {
    const site = c.details.sites?.[0];
    const detail = site?.site || c.details.email || site?.phone || site?.contact || c.id.slice(0, 8);
    return { value: c.id, label: duplicates.has(c.name.trim().toLowerCase()) ? c.name + " · " + detail : c.name };
  });
  if (value && !options.some((o) => o.value === value))
    options.unshift({ value, label: clientName || "Unavailable" });
  const picker = loading ? (
    <span
      role="status"
      aria-live="polite"
      className="flex min-h-8 items-center gap-2 text-sm text-muted-foreground"
    >
      <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" /> Loading clients…
    </span>
  ) : (
    <SearchPicker
      variant={inline ? "outline" : "secondary"}
      compact={inline}
      id={id}
      name="clientId"
      aria-label="Client"
      title="Choose a client"
      searchLabel="Search clients"
      closeLabel="Close client picker"
      noneLabel={inline ? "Choose client" : "No client"}
      disabled={disabled}
      value={value}
      options={options}
      onValueChange={(next) => {
        if (next !== value) onSelect(clients.find((c) => c.id === next));
      }}
    />
  );
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <Label htmlFor={loading ? undefined : id}>Client</Label>
          {inline && <div className="min-w-0 flex-1 basis-32 max-w-64">{picker}</div>}
        </div>
        <Button
          type="button"
          variant="link"
          className="h-auto gap-1 px-0 py-0 text-xs"
          disabled={loading || disabled}
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden className="size-3.5" />
          Add client
        </Button>
      </div>
      {!inline && picker}
      {adding && (
        <ResourceDialog
          row={{ id: "", version: 0, kind: "client", active: true, name: "", details: { notes: "" } }}
          resources={clients}
          close={() => setAdding(false)}
          saved={(id, name, sites) => {
            setAdding(false);
            onSelect({ id, name, kind: "client", active: true, version: 1, details: { notes: "", sites } });
            reload();
          }}
        />
      )}
    </div>
  );
}
