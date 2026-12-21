"use client";
import { useState, type FormEvent } from "react";
import {
  Users,
  Truck,
  Car,
  LayoutGrid,
  CalendarOff,
  Copy,
  Download,
  Pencil,
  Printer,
  RefreshCw,
  X,
} from "lucide-react";
import { busyResources, localTime, dispatchText, mapUrl, type Booking, type Resource } from "@/lib/dispatch";
import { workspaceRequest, workspaceToday, zonedInstant } from "@/lib/workspace-client";
import { useSchedule } from "./use-schedule";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { DispatchSummary } from "./dispatch-fields";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { Tabs, TabsContent } from "./ui/tabs";
import { Switch } from "./ui/switch";
import { Label } from "./ui/label";
import { Badge } from "./ui/badge";
import { ResourceTabs, ResourceSearch } from "./dispatch-controls";
import { TimePicker } from "./ui/time-picker";
import { Textarea } from "./ui/textarea";

function Timeline({ items, date, zone }: { items: Booking[]; date: string; zone: string }) {
  const day = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: zone,
  });
  function position(iso: string) {
    const [h, m] = localTime(iso, zone).split(":").map(Number);
    const local = day.format(new Date(iso));
    return local < date ? 0 : local > date ? 100 : (h * 60 + m) / 14.4;
  }
  return (
    <div aria-hidden className="relative my-2 h-2 rounded bg-muted">
      {items.map((b) => {
        const left = position(b.starts_at);
        return (
          <span
            key={b.id}
            className={
              b.task_id ? "absolute h-full rounded bg-primary" : "absolute h-full rounded bg-muted-foreground"
            }
            style={{ left: left + "%", width: Math.max(0, position(b.ends_at) - left) + "%" }}
          />
        );
      })}
    </div>
  );
}

export function AvailabilityPanel() {
  const { directory, loadTask } = useWorkspaceData();
  const [date, setDate] = useState(() => workspaceToday(directory.settings.timezone));
  const [start, setStart] = useState("08:00"),
    [end, setEnd] = useState("17:00");
  const [filter, setFilter] = useState("all"),
    [query, setQuery] = useState("");
  const [free, setFree] = useState(false);
  const [blocking, setBlocking] = useState<Resource | null>(null);
  const [message, setMessage] = useState(""),
    [fallback, setFallback] = useState("");
  const [pending, setPending] = useState(false);
  const { data, error, reload, zone } = useSchedule(date);
  const actions = useTaskActions();
  const busy = busyResources(data?.bookings || [], date, start, end, zone);
  const rows = data?.resources.filter(
    (r) =>
      r.active &&
      r.kind !== "client" &&
      (filter === "all" || filter === r.kind || (filter === "driver" && r.details.driver)) &&
      (!free || (busy && !busy.has(r.id))) &&
      [r.name, r.details.plate, r.details.type, r.details.skills, r.details.position]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function clock(iso: string) {
    return localTime(iso, zone);
  }
  function interval(b: Booking) {
    const format = new Intl.DateTimeFormat("sv-SE", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: zone,
    });
    const point = (iso: string) => {
      const day = format.format(new Date(iso));
      return (day === date ? "" : day + " ") + clock(iso);
    };
    return point(b.starts_at) + " – " + point(b.ends_at);
  }
  async function run(work: () => Promise<void>) {
    setPending(true);
    setMessage("");
    setFallback("");
    try {
      await work();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  const heading = "Daily deployment · " + date + " · " + zone;
  const sheets = (data?.jobs || []).map((j) =>
    [
      j.title,
      [j.project, j.assignee].filter(Boolean).join(" · "),
      "Clock-in " + clock(j.scheduled_start) + " · Return " + clock(j.scheduled_end),
      dispatchText(j.dispatch),
      j.dispatch.site && mapUrl(j.dispatch.site),
    ]
      .filter(Boolean)
      .join("\n"),
  );
  async function output(mode: "copy" | "print" | "pdf") {
    const text = [heading, ...sheets].join("\n\n");
    if (mode === "copy") {
      try {
        await navigator.clipboard.writeText(text);
        setMessage("Deployment sheet copied.");
      } catch {
        setFallback(text);
        setMessage("Select the text below to copy.");
      }
    } else if (mode === "print") {
      const popup = window.open("", "_blank");
      if (!popup) throw new Error("Allow pop-ups to print.");
      popup.opener = null;
      popup.document.title = heading;
      const pre = popup.document.createElement("pre");
      pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 sans-serif";
      pre.textContent = text;
      popup.document.body.append(pre);
      popup.print();
    } else {
      const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF();
      autoTable(doc, {
        head: [[heading]],
        body: sheets.map((sheet) => [sheet]),
        rowPageBreak: "avoid",
        styles: { overflow: "linebreak", cellPadding: 4 },
      });
      doc.save("deployment-" + date + ".pdf");
    }
  }
  return (
    <section className="min-w-0 space-y-5">
      <Tabs className="min-w-0 gap-4" value={filter} onValueChange={setFilter}>
        <ResourceTabs
          label="Availability"
          items={[
            ["all", "All", LayoutGrid],
            ["person", "Manpower", Users],
            ["driver", "Drivers", Car],
            ["vehicle", "Vehicles", Truck],
          ]}
        />
        <TabsContent variant="card" value={filter} className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <ResourceSearch
              label="Search resources"
              placeholder="Search…"
              value={query}
              onChange={setQuery}
            />
            <Label className="min-h-9 max-[480px]:order-last max-[480px]:basis-full">
              <Switch checked={free} onCheckedChange={setFree} />
              Available only
            </Label>
            <CreateButton
              className="ml-auto"
              item="Task"
              disabled={!busy || !data}
              onClick={() => actions.create({ date, endDate: date, time: start, endTime: end })}
            />
          </div>
          <div className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
            <div className="col-span-2 sm:w-44">
              <FormField label="Date">
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setMessage("");
                    setFallback("");
                  }}
                />
              </FormField>
            </div>
            <FormField label="From">
              <TimePicker value={start} onChange={(e) => setStart(e.target.value)} />
            </FormField>
            <FormField label="To">
              <TimePicker value={end} onChange={(e) => setEnd(e.target.value)} />
            </FormField>
            <div className="col-span-2 flex items-center justify-between gap-3 sm:ml-auto">
              <span className="text-xs text-muted-foreground">{zone}</span>
              <Button
                size="icon"
                variant="ghost"
                title="Refresh availability"
                aria-label="Refresh availability"
                onClick={reload}
              >
                <RefreshCw />
              </Button>
            </div>
          </div>
          {!busy && (
            <p role="alert" className="text-sm text-destructive">
              Choose a valid date and an end time after the start time.
            </p>
          )}
          {error ? (
            <p role="alert">
              {error} <Button onClick={reload}>Retry</Button>
            </p>
          ) : !data ? (
            date && <p role="status">Checking availability…</p>
          ) : (
            <>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {!rows?.length && (
                  <li className="p-4 text-sm text-muted-foreground">
                    {data.resources.some((r) => r.active && r.kind !== "client")
                      ? "No matches."
                      : "Add workers or vehicles in People & Vehicles."}
                  </li>
                )}
                {rows?.map((r) => {
                  const items = data.bookings.filter((b) => b.resource_id === r.id);
                  const block = "Block time for " + r.name;
                  return (
                    <li key={r.id} className="space-y-1 p-4">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1 wrap-anywhere">
                          <p className="font-medium">{r.name}</p>
                          <span className="block text-xs text-muted-foreground">
                            {[
                              r.details.plate,
                              r.details.type,
                              r.details.position,
                              r.details.driver && "Driver",
                              r.details.skills,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </div>
                        {busy && (
                          <Badge variant={busy.has(r.id) ? "hold" : "done"}>
                            {busy.has(r.id) ? "Busy" : "Available"}
                          </Badge>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          title={block}
                          aria-label={block}
                          disabled={!busy || pending}
                          onClick={() => setBlocking(r)}
                        >
                          <CalendarOff />
                        </Button>
                      </div>
                      {items.length > 0 && (
                        <>
                          <Timeline items={items} date={date} zone={zone} />
                          <div
                            aria-hidden
                            className="flex justify-between text-xs tabular-nums text-muted-foreground"
                          >
                            {["00", "06", "12", "18", "24"].map((t) => (
                              <span key={t}>{t}:00</span>
                            ))}
                          </div>
                        </>
                      )}
                      {items.map((b) => {
                        const release = "Release " + b.reason + " for " + r.name;
                        return (
                          <div
                            key={b.id}
                            className="flex items-center justify-between gap-2 text-sm wrap-anywhere"
                          >
                            {interval(b)} · {b.title || b.reason}
                            {!b.task_id && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={release}
                                title={release}
                                disabled={pending}
                                onClick={() => {
                                  if (window.confirm("Release " + interval(b) + " for " + r.name + "?"))
                                    void run(async () => {
                                      await workspaceRequest("/resources/" + b.id, "PATCH", {
                                        action: "release",
                                      });
                                      reload();
                                    });
                                }}
                              >
                                <X />
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </TabsContent>
      </Tabs>
      {data && (
        <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold">Daily deployment</h2>
            {(
              [
                ["copy", "Copy deployment sheet", Copy],
                ["print", "Print deployment sheet", Printer],
                ["pdf", "Download deployment PDF", Download],
              ] as const
            ).map(([mode, label, Icon]) => (
              <Button
                key={mode}
                variant="outline"
                size="icon"
                title={label}
                aria-label={label}
                disabled={pending || !sheets.length}
                onClick={() => void run(() => output(mode))}
              >
                <Icon />
              </Button>
            ))}
          </div>
          {message && <p role="status">{message}</p>}
          {fallback && (
            <Textarea
              aria-label="Deployment text"
              readOnly
              value={fallback}
              onFocus={(e) => e.target.select()}
            />
          )}
          {!sheets.length && <p className="text-sm text-muted-foreground">No dispatches for this date.</p>}
          <div className="grid gap-4 xl:grid-cols-2">
            {data.jobs.map((j) => (
              <article
                key={j.id}
                className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-4 wrap-anywhere"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">{j.title}</h3>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={"Edit " + j.title}
                    aria-label={"Edit " + j.title}
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        const task = await loadTask(j.id);
                        if (task) actions.open(task);
                        else throw new Error("Refresh to load this task.");
                      })
                    }
                  >
                    <Pencil />
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  {[j.project, j.assignee].filter(Boolean).join(" · ")}
                </p>
                <p className="text-sm">
                  Clock-in {clock(j.scheduled_start)} · Return {clock(j.scheduled_end)}
                </p>
                <DispatchSummary value={j.dispatch} />
              </article>
            ))}
          </div>
        </section>
      )}
      {blocking && (
        <BlockDialog
          row={blocking}
          date={date}
          start={start}
          end={end}
          zone={zone}
          close={() => setBlocking(null)}
          saved={() => {
            setBlocking(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function BlockDialog({
  row,
  date,
  start,
  end,
  zone,
  close,
  saved,
}: {
  row: Resource;
  date: string;
  start: string;
  end: string;
  zone: string;
  close: () => void;
  saved: () => void;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const fields = new FormData(e.currentTarget);
    setPending(true);
    setError("");
    try {
      await workspaceRequest("/resources", "POST", {
        action: "block",
        resource: row.id,
        reason: fields.get("reason"),
        start: zonedInstant(date, start, zone),
        end: zonedInstant(String(fields.get("date")), String(fields.get("end")), zone),
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  }
  return (
    <FormDialog
      title={"Block time for " + row.name}
      closeLabel="Close unavailable period"
      busy={pending}
      onClose={close}
    >
      <form onSubmit={submit} className="space-y-4">
        <p>
          From {date} at {start} · {zone}
        </p>
        <FormField label="Until date">
          <Input type="date" name="date" required min={date} defaultValue={date} disabled={pending} />
        </FormField>
        <FormField label="Until time">
          <TimePicker name="end" required defaultValue={end} disabled={pending} />
        </FormField>
        <FormField label="Reason">
          <Input
            name="reason"
            maxLength={160}
            required
            defaultValue={row.kind === "vehicle" ? "Maintenance" : "Leave"}
            disabled={pending}
          />
        </FormField>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <FormDialogFooter>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Block time"}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
