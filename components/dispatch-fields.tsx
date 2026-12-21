"use client";
import { X } from "lucide-react";
import {
  busyResources,
  dispatchText,
  emptySite,
  mapUrl,
  type Dispatch,
  type Repeat,
  type Resource,
} from "@/lib/dispatch";
import { workspaceToday } from "@/lib/workspace-client";
import { useSchedule } from "./use-schedule";
import { FormField } from "./form-field";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { NativeSelect } from "./ui/native-select";
import { TimePicker } from "./ui/time-picker";

export function DispatchSummary({ value }: { value: Dispatch }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="whitespace-pre-line wrap-anywhere">{dispatchText(value)}</p>
      {value.site && (
        <a className="text-primary underline" href={mapUrl(value.site)} target="_blank" rel="noreferrer">
          Open in Google Maps
        </a>
      )}
    </div>
  );
}

export function RepeatFields({ value, onChange }: { value?: Repeat; onChange: (value?: Repeat) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Repeat">
        <NativeSelect
          value={value?.frequency || ""}
          onChange={(e) =>
            onChange(
              e.target.value
                ? { frequency: e.target.value as Repeat["frequency"], count: value?.count || 2 }
                : undefined,
            )
          }
        >
          <option value="">Does not repeat</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </NativeSelect>
      </FormField>
      {value && (
        <>
          <FormField label="Total tasks">
            <Input
              type="number"
              min={2}
              max={26}
              required
              value={value.count || ""}
              onChange={(e) => onChange({ ...value, count: Number(e.target.value) })}
            />
          </FormField>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Creates 2–26 independent tasks including this one. Leave WBS blank. A conflict cancels the entire
            series.
          </p>
        </>
      )}
    </div>
  );
}

type Props = {
  date: string;
  endDate: string;
  start: string;
  end: string;
  taskId?: string;
  project?: { clientName?: string; siteAddress?: string };
  value?: Dispatch | null;
  onChange: (d: Dispatch | null) => void;
};
export function DispatchFields({ date, endDate, start, end, taskId, project, value: d, onChange }: Props) {
  const { data, error, reload, zone } = useSchedule(d ? date || workspaceToday() : "");
  const busy = data && date === endDate ? busyResources(data.bookings, date, start, end, zone, taskId) : null;
  const active = data?.resources.filter((r) => r.active) || [];
  const clients = active.filter((r) => r.kind === "client");
  const workers = active.filter((r) => r.kind === "person");
  const vehicles = active.filter((r) => r.kind === "vehicle");
  const sites = clients.find((c) => c.id === d?.clientId)?.details.sites || [];
  const update = (patch: Partial<Dispatch>) => {
    if (d) onChange({ ...d, ...patch });
  };
  function options(rows: Resource[], selected = "", name = "") {
    return (
      <>
        {selected && !rows.some((r) => r.id === selected) && (
          <option value={selected}>{name || "Unavailable"}</option>
        )}
        {rows.map((r) => (
          <option key={r.id} value={r.id} disabled={busy?.has(r.id)}>
            {[r.name, r.details.plate, r.details.position, busy?.has(r.id) ? "Busy" : ""]
              .filter(Boolean)
              .join(" · ")}
          </option>
        ))}
      </>
    );
  }
  const conflicts =
    d && busy
      ? [d.driverId, d.vehicleId, ...d.crew.map((w) => w.id)].filter(
          (id, i, ids) => busy.has(id) && ids.indexOf(id) === i,
        )
      : [];
  function alternatives(id: string) {
    if (!d || !busy) return "";
    const selected = active.find((r) => r.id === id);
    const assigned = new Set([d.driverId, d.vehicleId, ...d.crew.map((w) => w.id)]);
    const replacements = (id === d.vehicleId ? vehicles : workers).filter(
      (r) => !busy.has(r.id) && !assigned.has(r.id) && (id !== d.driverId || r.details.driver),
    );
    const matches = replacements
      .slice(0, 3)
      .map((r) => [r.name, r.details.plate].filter(Boolean).join(" · "));
    return (
      (selected?.name || "Resource") +
      " is busy. " +
      (matches.length
        ? "Available replacements include " + matches.join(", ") + "."
        : "Choose a different time.")
    );
  }
  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Checkbox
          checked={!!d}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? {
                    ...emptySite,
                    clientId: "",
                    client: project?.clientName || "",
                    site: project?.siteAddress || "",
                    crew: [],
                    driverId: "",
                    vehicleId: "",
                    departure: "",
                    arrival: "",
                    completion: "",
                  }
                : null,
            )
          }
        />
        Dispatch details
      </label>
      {d && (
        <>
          <p className="text-sm text-muted-foreground">
            Start time is clock-in. End time is return. All bookings use this full window in {zone}.
          </p>
          {error ? (
            <p role="alert">
              {error}{" "}
              <Button type="button" onClick={reload}>
                Retry
              </Button>
            </p>
          ) : !data ? (
            <p role="status">Checking availability…</p>
          ) : !busy ? (
            <p role="status">Choose start and end times on the same day to check availability.</p>
          ) : conflicts.length ? (
            <div role="alert" className="space-y-1 text-sm text-destructive wrap-anywhere">
              {conflicts.map((id) => (
                <p key={id}>{alternatives(id)}</p>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {workers.filter((w) => !busy.has(w.id)).length} workers and{" "}
              {vehicles.filter((v) => !busy.has(v.id)).length} vehicles available. Manage entries in
              Directory.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Client">
              <NativeSelect
                value={d.clientId}
                onChange={(e) => {
                  const c = clients.find((c) => c.id === e.target.value);
                  update({
                    clientId: c?.id || "",
                    client: c?.name || "",
                    ...(c?.details.sites?.[0] || emptySite),
                  });
                }}
              >
                <option value="">Enter manually</option>
                {options(clients, d.clientId, d.client)}
              </NativeSelect>
            </FormField>
            {!d.clientId && (
              <FormField label="Client name">
                <Input
                  maxLength={160}
                  value={d.client}
                  onChange={(e) => update({ client: e.target.value })}
                />
              </FormField>
            )}
            {sites.length > 1 && (
              <FormField label="Saved site">
                <NativeSelect
                  value=""
                  onChange={(e) => {
                    if (e.target.value) update(sites[Number(e.target.value)]);
                  }}
                >
                  <option value="">Choose site</option>
                  {sites.map((s, i) => (
                    <option key={i} value={i}>
                      {s.site || s.contact || i + 1}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            )}
            <div className="sm:col-span-2">
              <FormField label="Site address">
                <Input maxLength={500} value={d.site} onChange={(e) => update({ site: e.target.value })} />
              </FormField>
            </div>
            <FormField label="Contact person">
              <Input
                maxLength={160}
                value={d.contact}
                onChange={(e) => update({ contact: e.target.value })}
              />
            </FormField>
            <FormField label="Phone">
              <Input
                type="tel"
                maxLength={60}
                value={d.phone}
                onChange={(e) => update({ phone: e.target.value })}
              />
            </FormField>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["departure", "arrival", "completion"] as const).map((k) => (
              <FormField
                key={k}
                label={
                  { departure: "Departure", arrival: "Expected arrival", completion: "Expected finish" }[k]
                }
              >
                <TimePicker value={d[k]} onChange={(e) => update({ [k]: e.target.value })} />
              </FormField>
            ))}
          </div>
          <FormField label="Add worker">
            <NativeSelect
              value=""
              disabled={d.crew.length >= 50}
              onChange={(e) => {
                const r = workers.find((w) => w.id === e.target.value);
                if (r) update({ crew: [...d.crew, { id: r.id, name: r.name, role: "" }] });
              }}
            >
              <option value="">Select manpower</option>
              {options(workers.filter((w) => !d.crew.some((c) => c.id === w.id)))}
            </NativeSelect>
          </FormField>
          {d.crew.map((w, i) => (
            <div className="flex items-center gap-2" key={w.id}>
              <span className="min-w-0 flex-1 wrap-anywhere text-sm">
                {w.name}
                {busy?.has(w.id) && " · Busy"}
              </span>
              <Input
                className="min-w-0 flex-1"
                aria-label={"Role for " + w.name}
                placeholder="Lead, Assist, QA"
                maxLength={80}
                value={w.role}
                onChange={(e) =>
                  update({ crew: d.crew.map((c, j) => (i === j ? { ...c, role: e.target.value } : c)) })
                }
              />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={"Remove " + w.name}
                title={"Remove " + w.name}
                onClick={() => update({ crew: d.crew.filter((c) => c.id !== w.id) })}
              >
                <X />
              </Button>
            </div>
          ))}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Driver">
              <NativeSelect value={d.driverId} onChange={(e) => update({ driverId: e.target.value })}>
                <option value="">None</option>
                {options(
                  workers.filter((w) => w.details.driver),
                  d.driverId,
                  d.driver,
                )}
              </NativeSelect>
            </FormField>
            <FormField label="Vehicle">
              <NativeSelect value={d.vehicleId} onChange={(e) => update({ vehicleId: e.target.value })}>
                <option value="">None</option>
                {options(vehicles, d.vehicleId, d.vehicle)}
              </NativeSelect>
            </FormField>
          </div>
        </>
      )}
    </div>
  );
}
