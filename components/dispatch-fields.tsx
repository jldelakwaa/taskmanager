"use client";

import { LoadingIndicator } from "./loading-state";
import { useState } from "react";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { AssignmentCard, DispatchPicker } from "./dispatch-picker";
import { ClientPicker } from "./client-picker";
import { Settings2 } from "lucide-react";
import {
  busyResources,
  localTime,
  selectedDrivers,
  selectedVehicles,
  dispatchText,
  emptySite,
  mapUrl,
  type Dispatch,
  type Repeat,
  type Site,
} from "@/lib/dispatch";

import type { useSchedule } from "./use-schedule";
import { FormField } from "./form-field";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { SearchPicker } from "./ui/search-picker";
import { NativeSelect } from "./ui/native-select";
import { TimePicker } from "./ui/time-picker";

export function ClientDetails({
  value,
  sites = [],
  onSite,
}: {
  value: Site;
  sites?: Site[];
  onSite?: (site: Site) => void;
}) {
  const { site, contact, phone } = value;
  const canChoose = sites.length > 1 && onSite;
  if (!site && !contact && !phone && !canChoose) return null;
  const index = sites.findIndex((s) => s.site === site && s.contact === contact && s.phone === phone);
  return (
    <ul
      aria-label="Client details"
      className="list-disc pl-5 space-y-0.5 text-sm leading-5 wrap-anywhere marker:text-primary"
    >
      {(site || canChoose) && (
        <li>
          <span className="text-muted-foreground">Site address: </span>
          {canChoose ? (
            <SearchPicker
              name="dispatchSite"
              aria-label="Saved site"
              title="Choose a site"
              searchLabel="Search sites"
              closeLabel="Close site picker"
              variant="link"
              allowClear={false}
              value={String(index)}
              noneLabel={site || "Choose site"}
              options={sites.map((s, i) => ({
                value: String(i),
                label: s.site || s.contact || s.phone || "Site " + (i + 1),
              }))}
              onValueChange={(id) => onSite(sites[Number(id)])}
            />
          ) : (
            site
          )}
        </li>
      )}
      {contact && (
        <li>
          <span className="text-muted-foreground">Contact person: </span>
          {contact}
        </li>
      )}
      {phone && (
        <li>
          <span className="text-muted-foreground">Phone: </span>
          {phone}
        </li>
      )}
    </ul>
  );
}

function crewMembers(value: Dispatch) {
  return value.crew.map((w) => ({ id: w.id, name: w.name || "Unavailable", role: w.role }));
}

export function DispatchReadOnly({ value }: { value: Dispatch }) {
  return (
    <div className="space-y-3">
      <div className="space-y-1 rounded-lg border border-border p-3 text-sm wrap-anywhere">
        <p className="font-medium">{value.client || "Dispatch"}</p>
        <ClientDetails value={value} />
        {value.site && (
          <a className="text-primary underline" href={mapUrl(value.site)} target="_blank" rel="noreferrer">
            Open in Google Maps
          </a>
        )}
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        {value.departure && <span>Departure {value.departure}</span>}
        {value.arrival && <span>Expected arrival {value.arrival}</span>}
        {value.completion && <span>Expected finish {value.completion}</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <AssignmentCard label="Workers" selected={crewMembers(value)} />
        <AssignmentCard label="Drivers" selected={selectedDrivers(value)} />
        <AssignmentCard label="Vehicles" selected={selectedVehicles(value)} />
      </div>
    </div>
  );
}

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

export function RepeatSettings({
  value: current,
  onChange: apply,
  disabled,
}: {
  value?: Repeat;
  onChange: (value?: Repeat) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, onChange] = useState(current);
  return (
    <>
      <Button
        type="button"
        aria-label="Additional settings"
        title="Additional settings"
        variant="ghost"
        size="icon"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          onChange(current);
          setOpen(true);
        }}
        className="relative text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
      >
        <Settings2 aria-hidden />
        {current && (
          <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-primary-foreground" />
        )}
      </Button>
      {open && (
        <FormDialog
          title="Additional settings"
          closeLabel="Close additional settings"
          onClose={() => setOpen(false)}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              event.stopPropagation();
              apply(value);
              setOpen(false);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Repeatable">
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
                    Create 2–26 linked tasks. A booking conflict cancels the entire series.
                  </p>
                </>
              )}
            </div>
            <FormDialogFooter>
              <Button type="submit">Apply</Button>
            </FormDialogFooter>
          </form>
        </FormDialog>
      )}
    </>
  );
}

type Props = {
  schedule: ReturnType<typeof useSchedule>;
  date: string;
  endDate: string;
  start: string;
  end: string;
  taskId?: string;
  project?: { clientName?: string; siteAddress?: string };
  value?: Dispatch | null;
  onChange: (d: Dispatch | null) => void;
};
export function DispatchFields({
  schedule,
  date,
  endDate,
  start,
  end,
  taskId,
  project,
  value: d,
  onChange,
}: Props) {
  const { data, error, reload, zone } = schedule;
  const busy = data && date === endDate ? busyResources(data.bookings, date, start, end, zone, taskId) : null;
  const reasons = new Map<string,string>();
  if (busy && data) for (const b of data.bookings) {
    if (!busy.has(b.resource_id) || b.task_id===taskId || reasons.has(b.resource_id)) continue;
    const from = localTime(b.starts_at,zone), to = localTime(b.ends_at,zone);
    if(from < to && (from>=end || to<=start)) continue;
    reasons.set(b.resource_id,(b.title || b.reason || "Booked")+" · "+from+" – "+to);
  }
  const active = data?.resources.filter((r) => r.active) || [];
  const clients = active.filter((r) => r.kind === "client");
  const workers = active.filter((r) => r.kind === "person");
  const vehicles = active.filter((r) => r.kind === "vehicle");
  const sites = clients.find((c) => c.id === d?.clientId)?.details.sites || [];
  const update = (patch: Partial<Dispatch>) => {
    if (d) onChange({ ...d, ...patch });
  };
  const drivers = d ? selectedDrivers(d) : [];
  const vans = d ? selectedVehicles(d) : [];
  const driverIds = drivers.map((r) => r.id);
  const vehicleIds = vans.map((r) => r.id);
  const conflicts =
    d && busy
      ? [...driverIds, ...vehicleIds, ...d.crew.map((w) => w.id)].filter(
          (id, i, ids) => busy.has(id) && ids.indexOf(id) === i,
        )
      : [];
  function alternatives(id: string) {
    if (!d || !busy) return "";
    const selected = active.find((r) => r.id === id);
    const assigned = new Set([...driverIds, ...vehicleIds, ...d.crew.map((w) => w.id)]);
    const replacements = (vehicleIds.includes(id) ? vehicles : workers).filter(
      (r) => !busy.has(r.id) && !assigned.has(r.id) && (!driverIds.includes(id) || r.details.driver),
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
      <label className="flex min-h-9 items-center gap-2 font-medium">
        <Checkbox
          name="dispatchEnabled"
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
                    drivers: [],
                    vehicles: [],
                    departure: "",
                    arrival: "",
                    completion: "",
                  }
                : null,
            )
          }
        />
        Dispatch
      </label>
      {d && (
        <>
          {!date || !endDate || date !== endDate || !start || !end || start >= end ? (
            <p role="status" className="text-sm text-destructive">
              {!date || !endDate || date !== endDate ? "Dispatch must start and end on the same day."
                : !start || !end ? "Enter clock-in and return times to check availability."
                : "Return must be after clock-in."}
            </p>
          ) : error ? (
            <p role="alert">
              {error}{" "}
              <Button type="button" onClick={reload}>
                Retry
              </Button>
            </p>
          ) : !data ? (
            <LoadingIndicator label="Checking availability…" />
          ) : !busy ? <p role="alert">Check the dispatch times.</p> : conflicts.length ? (
            <div role="alert" className="space-y-1 text-sm text-destructive wrap-anywhere">
              {conflicts.map((id) => (
                <p key={id}>{alternatives(id)}</p>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {workers.filter((w) => !busy.has(w.id)).length} workers and{" "}
              {vehicles.filter((v) => !busy.has(v.id)).length} vehicles available.
            </p>
          )}
          <div className="space-y-1.5 rounded-lg border border-border bg-card px-3 py-2">
            <ClientPicker
              inline
              loading={!data && !error}
              clients={clients}
              clientId={d.clientId}
              clientName={d.client}
              reload={reload}
              disabled={!data}
              onSelect={(client) =>
                update({
                  clientId: client?.id || "",
                  client: client?.name || "",
                  ...(client?.details.sites?.[0] || emptySite),
                })
              }
            />
            <ClientDetails value={d} sites={sites} onSite={update} />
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
          <div className="grid gap-3 sm:grid-cols-3" data-slot="dispatch-assignments">
            <DispatchPicker
              label="Workers"
              items={workers}
              selected={crewMembers(d)}
              disabled={!busy}
              reasons={reasons}
              busy={busy}
              onChange={(rows) =>
                update({
                  crew: rows.map((row) => ({
                    ...row,
                    role: d.crew.find((w) => w.id === row.id)?.role || "",
                  })),
                })
              }
            />
            <DispatchPicker
              label="Drivers"
              items={workers.filter((w) => w.details.driver)}
              selected={drivers}
              disabled={!busy}
              reasons={reasons}
              busy={busy}
              onChange={(drivers) => update({ drivers })}
            />
            <DispatchPicker
              label="Vehicles"
              items={vehicles}
              selected={vans}
              disabled={!busy}
              reasons={reasons}
              busy={busy}
              onChange={(vehicles) => update({ vehicles })}
            />
          </div>
        </>
      )}
    </div>
  );
}
