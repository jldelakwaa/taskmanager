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
import { ResourceDialog } from "./dispatch-directory";
import { useSchedule } from "./use-schedule";
import { useWorkspaceData } from "./workspace-data";
import { useTaskActions } from "./task-actions";
import { DispatchSummary } from "./dispatch-fields";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { RichTextView } from "./rich-text-view";
import { Tabs, TabsContent } from "./ui/tabs";
import { Switch } from "./ui/switch";
import { Label } from "./ui/label";
import { Table, TableHeader, TableHead, TableRow, TableCell, TableBody } from "./ui/table";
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
  const [editing, setEditing] = useState<Resource | null>(null);
  const [inactive, setInactive] = useState(false);
  function createResource(kind: "person" | "vehicle") {
    setEditing({
      id: "",
      version: 0,
      active: true,
      kind,
      name: "",
      details: { notes: "", driver: filter === "driver" },
    });
  }
  const [blocking, setBlocking] = useState<Resource | null>(null);
  const [message, setMessage] = useState(""),
    [fallback, setFallback] = useState("");
  const [pending, setPending] = useState(false);
  const { data, error, reload, zone } = useSchedule(date);
  const actions = useTaskActions();
  const busy = busyResources(data?.bookings || [], date, start, end, zone);
  const rows = data?.resources.filter(
    (r) =>
      (r.active || inactive) &&
      r.kind !== "client" &&
      (filter === "all" || filter === r.kind || (filter === "driver" && r.details.driver)) &&
      (!free || (r.active && busy && !busy.has(r.id))) &&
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
  async function output(mode: "copy" | "print" | "pdf", index?: number) {
    const text = index === undefined ? [heading, ...sheets].join("\n\n") : ["Dispatch · " + date + " · " + zone, sheets[index]].join("\n\n");
    if (mode === "copy") {
      try {
        await navigator.clipboard.writeText(text);
        setMessage(index === undefined ? "Deployment sheet copied." : "Dispatch copied.");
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
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <ResourceTabs
            label="Availability"
            items={[
              ["all", "All", LayoutGrid],
              ["person", "Manpower", Users],
              ["driver", "Drivers", Car],
              ["vehicle", "Vehicles", Truck],
            ]}
          />
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
            <Label className="shrink-0 whitespace-nowrap">
              <Switch
                checked={inactive}
                onCheckedChange={(v) => {
                  setInactive(v);
                  if (v) setFree(false);
                }}
              />
              Show inactive
            </Label>
            <Label className="shrink-0 whitespace-nowrap">
              <Switch
                checked={free}
                onCheckedChange={(v) => {
                  setFree(v);
                  if (v) setInactive(false);
                }}
              />
              Available only
            </Label>
          </div>{" "}
        </div>
        <TabsContent variant="card" value={filter} className="min-w-0 space-y-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:justify-between xl:items-start">
            {" "}
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3 sm:flex sm:flex-wrap sm:[&>div]:min-w-0">
              <div className="col-start-3 row-start-1 sm:order-last">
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
              <div className="col-span-2 sm:w-44">
                <FormField variant="compact" label="Date">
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
              <div className="col-span-3 grid grid-cols-2 gap-3 sm:contents">
                <FormField variant="compact" label="From">
                  <TimePicker value={start} onChange={(e) => setStart(e.target.value)} />
                </FormField>
                <FormField variant="compact" label="To">
                  <TimePicker value={end} onChange={(e) => setEnd(e.target.value)} />
                </FormField>
              </div>
            </div>
            <div className="flex flex-col items-end gap-2 xl:w-64">
              <div className="w-full">
                {" "}
                <ResourceSearch
                  label="Search resources"
                  placeholder="Search…"
                  value={query}
                  onChange={setQuery}
                />
              </div>{" "}
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                {filter !== "vehicle" && (
                  <CreateButton
                    item="Worker"
                    disabled={!data || pending}
                    onClick={() => createResource("person")}
                  />
                )}
                {(filter === "vehicle" || filter === "all") && (
                  <CreateButton
                    item="Vehicle"
                    disabled={!data || pending}
                    onClick={() => createResource("vehicle")}
                  />
                )}
              </div>
            </div>
          </div>{" "}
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
              <div className="overflow-hidden rounded-lg border border-border">
                <Table aria-label="Manpower and vehicle availability" className="table-fixed">
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" className="px-3">
                        {filter === "vehicle"
                          ? "Vehicle"
                          : filter === "person" || filter === "driver"
                            ? "Worker"
                            : "Name"}
                      </TableHead>
                      <TableHead scope="col" className="hidden md:table-cell">
                        {filter === "vehicle" ? "Type" : filter === "all" ? "Position / Type" : "Position"}
                      </TableHead>
                      <TableHead scope="col" className="hidden lg:table-cell">
                        {filter === "vehicle" ? "Plate" : filter === "all" ? "Skills / Plate" : "Skills"}
                      </TableHead>
                      <TableHead scope="col" className="hidden w-28 sm:table-cell">
                        Status
                      </TableHead>
                      <TableHead scope="col" className="hidden w-[30%] md:table-cell">
                        Schedule
                      </TableHead>
                      <TableHead scope="col" className="w-24 text-right pr-3">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!rows?.length && (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="p-6 text-center whitespace-normal text-muted-foreground"
                        >
                          {data.resources.some((r) => r.kind !== "client")
                            ? "No matches."
                            : "No workers or vehicles yet."}
                        </TableCell>
                      </TableRow>
                    )}
                    {rows?.map((r) => {
                      const items = data.bookings.filter((b) => b.resource_id === r.id);
                      const block = "Block time for " + r.name;
                      const position = r.details.position || r.details.type;
                      const extra = r.details.skills ? (
                        <RichTextView doc={r.details.skillsDoc} text={r.details.skills} />
                      ) : (
                        r.details.plate
                      );
                      const status = !r.active ? (
                        <Badge variant="todo">Inactive</Badge>
                      ) : busy ? (
                        <Badge variant={busy.has(r.id) ? "hold" : "done"}>
                          {busy.has(r.id) ? "Busy" : "Available"}
                        </Badge>
                      ) : (
                        "—"
                      );
                      const schedule = items.length ? (
                        <>
                          <Timeline items={items} date={date} zone={zone} />
                          <div
                            aria-hidden
                            className="flex justify-between text-xs tabular-nums text-muted-foreground"
                          >
                            {["00", "12", "24"].map((t) => (
                              <span key={t}>{t}:00</span>
                            ))}
                          </div>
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
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      );
                      return (
                        <TableRow key={r.id}>
                          <TableCell className="whitespace-normal wrap-anywhere px-3 py-3">
                            <div className="flex flex-wrap items-center gap-2 font-medium">
                              <span className="min-w-0">{r.name}</span>
                              {r.details.driver && <Badge variant="progress">Driver</Badge>}
                            </div>
                            <p className="text-xs text-muted-foreground md:hidden">{position}</p>
                            <div className="text-xs whitespace-pre-line text-muted-foreground lg:hidden">
                              {extra}
                            </div>
                            <div className="mt-1 sm:hidden">{status}</div>
                            {items.length > 0 && <div className="mt-2 md:hidden">{schedule}</div>}
                          </TableCell>
                          <TableCell className="hidden md:table-cell whitespace-normal wrap-anywhere">
                            {position || "—"}
                          </TableCell>
                          <TableCell className="hidden lg:table-cell whitespace-pre-line wrap-anywhere">
                            {extra || "—"}
                          </TableCell>
                          <TableCell className="hidden sm:table-cell">{status}</TableCell>
                          <TableCell className="hidden md:table-cell whitespace-normal wrap-anywhere">
                            {schedule}
                          </TableCell>
                          <TableCell className="pr-3">
                            <div className="flex justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                title={block}
                                aria-label={block}
                                disabled={!r.active || !busy || pending}
                                onClick={() => setBlocking(r)}
                              >
                                <CalendarOff />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={"Edit " + r.name}
                                title={"Edit " + r.name}
                                disabled={pending}
                                onClick={() => setEditing(r)}
                              >
                                <Pencil />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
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
          {data.jobs.length > 0 && (
            <div className="rounded-lg border border-border overflow-hidden">
              <Table className="table-fixed" aria-label="Daily deployment">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col" className="px-3">
                      Task
                    </TableHead>
                    <TableHead scope="col" className="hidden md:table-cell w-44">
                      Clock-in / Return
                    </TableHead>
                    <TableHead scope="col" className="hidden md:table-cell">
                      Dispatch details
                    </TableHead>
                    <TableHead scope="col" className="w-16 pr-3 text-right sm:w-36">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.jobs.map((j,index) => {
                    const times = clock(j.scheduled_start) + " – " + clock(j.scheduled_end);
                    return (
                      <TableRow key={j.id}>
                        <TableCell className="px-3 py-3 whitespace-normal wrap-anywhere">
                          <p className="font-medium">{j.title}</p>
                          <p className="text-sm text-muted-foreground">
                            {[j.project, j.assignee].filter(Boolean).join(" · ")}
                          </p>
                          <div className="space-y-2 md:hidden">
                            <p>{times}</p>
                            <DispatchSummary value={j.dispatch} />
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell tabular-nums">{times}</TableCell>
                        <TableCell className="hidden md:table-cell whitespace-normal wrap-anywhere py-3">
                          <DispatchSummary value={j.dispatch} />
                        </TableCell>
                        <TableCell className="text-right pr-3"><div className="flex flex-col items-end justify-end gap-1 sm:flex-row">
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
                          {([["copy","Copy dispatch",Copy],["print","Print dispatch",Printer]] as const).map(([mode,label,Icon])=>
                            <Button key={mode} variant="ghost" size="icon" title={label+" for "+j.title} aria-label={label+" for "+j.title}
                              disabled={pending} onClick={()=>void run(()=>output(mode,index))}><Icon aria-hidden /></Button>)}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
      {editing && (
        <ResourceDialog
          row={editing}
          resources={data?.resources || []}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            reload();
          }}
        />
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
