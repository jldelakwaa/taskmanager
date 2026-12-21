"use client";

import { useId, useState, type FormEvent } from "react";
import { Pencil, Trash2, Users, Truck, Building2 } from "lucide-react";
import { emptySite, type Resource } from "@/lib/dispatch";
import { workspaceRequest, workspaceToday } from "@/lib/workspace-client";
import { useSchedule } from "./use-schedule";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Switch } from "./ui/switch";
import { Badge } from "./ui/badge";
import { Label } from "./ui/label";
import { Table, TableHeader, TableHead, TableRow, TableCell, TableBody } from "./ui/table";
import { ResourceSearch, ResourceTabs } from "./dispatch-controls";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Tabs, TabsContent } from "./ui/tabs";

const labels = { person: "Worker", vehicle: "Vehicle", client: "Client" } as const;
type Kind = Resource["kind"];

export function DirectoryPanel() {
  const { directory } = useWorkspaceData();
  const { data, error, reload } = useSchedule(workspaceToday(directory.settings.timezone));
  const [kind, setKind] = useState<Kind>("person");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Resource | null>(null);
  const rows = data?.resources.filter(
    (r) =>
      r.kind === kind &&
      [
        r.name,
        r.details.position,
        r.details.skills,
        r.details.driver ? "driver" : "",
        r.details.plate,
        r.details.type,
        r.details.email,
        ...(r.details.sites || []).flatMap((s) => Object.values(s)),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <Tabs
      className="min-w-0 gap-4"
      value={kind}
      onValueChange={(value) => {
        setKind(value as Kind);
        setQuery("");
      }}
    >
      <ResourceTabs
        label="People & Vehicles"
        items={[
          ["person", "Manpower", Users],
          ["vehicle", "Vehicles", Truck],
          ["client", "Clients", Building2],
        ]}
      />
      <TabsContent variant="card" className="min-w-0 space-y-4" value={kind}>
        <div className="flex items-center gap-2">
          <ResourceSearch
            label={"Search " + labels[kind].toLowerCase() + "s"}
            placeholder="Search…"
            value={query}
            onChange={setQuery}
          />
          <CreateButton
            className="ml-auto"
            disabled={!data}
            item={labels[kind]}
            onClick={() =>
              setEditing({ id: "", version: 0, name: "", active: true, kind, details: { notes: "" } })
            }
          />
        </div>
        {error ? (
          <p role="alert">
            {error} <Button onClick={reload}>Retry</Button>
          </p>
        ) : !rows ? (
          <p role="status">Loading…</p>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border">
            <Table className="table-fixed" aria-label={labels[kind] + "s"}>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col" className="px-3">
                    {labels[kind]}
                  </TableHead>
                  <TableHead scope="col" className="hidden px-3 md:table-cell">
                    {{ person: "Position", vehicle: "Plate number", client: "Email" }[kind]}
                  </TableHead>
                  <TableHead scope="col" className="hidden px-3 md:table-cell">
                    {{ person: "Skills", vehicle: "Vehicle type", client: "Sites & contacts" }[kind]}
                  </TableHead>
                  <TableHead scope="col" className="w-20 text-right px-3">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="p-6 text-center text-muted-foreground whitespace-normal"
                    >
                      {query ? "No matches." : "No " + labels[kind].toLowerCase() + "s yet."}
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((r) => {
                  const d = r.details,
                    action = "Edit " + r.name;
                  const info = d.position || d.plate || d.email;
                  const details =
                    d.skills ||
                    d.type ||
                    d.sites?.map((s) => [s.site, s.contact, s.phone].filter(Boolean).join(" · ")).join("\n");
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-normal wrap-anywhere px-3 py-3">
                        <div className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="min-w-0">{r.name}</span>
                          {d.driver && <Badge variant="progress">Driver</Badge>}
                          {!r.active && <Badge variant="todo">Inactive</Badge>}
                        </div>
                        <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground md:hidden">
                          {[info, details].filter(Boolean).join("\n")}
                        </p>
                      </TableCell>
                      {[info, details].map((text, i) => (
                        <TableCell
                          key={i}
                          className="hidden whitespace-pre-line wrap-anywhere px-3 py-3 md:table-cell"
                        >
                          {text || "—"}
                        </TableCell>
                      ))}
                      <TableCell className="text-right px-3">
                        <Button
                          variant="ghost"
                          size="icon"
                          title={action}
                          aria-label={action}
                          onClick={() => setEditing(r)}
                        >
                          <Pencil />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </TabsContent>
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
    </Tabs>
  );
}

function ResourceDialog({
  row,
  resources,
  close,
  saved,
}: {
  resources: Resource[];
  row: Resource;
  close: () => void;
  saved: () => void;
}) {
  const { directory } = useWorkspaceData();
  const { kind, details: d } = row;
  const listId = useId();
  const key = kind === "person" ? "position" : "type";
  const suggestions = new Map<string, string>();
  const clean = (value: string) => value.trim().replace(/\s+/gu, " ");
  for (const r of resources) {
    if (r.kind !== kind) continue;
    const text = clean(r.details[key] || "");
    if (text && !suggestions.has(text.toLowerCase())) suggestions.set(text.toLowerCase(), text);
  }
  const choices = (
    <datalist id={listId}>
      {Array.from(suggestions.values())
        .sort((a, b) => a.localeCompare(b))
        .map((text) => (
          <option key={text} value={text} />
        ))}
    </datalist>
  );
  const [sites, setSites] = useState(d.sites || [emptySite]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (kind !== "client") {
      const text = clean(String(fields[key] || ""));
      fields[key] = suggestions.get(text.toLowerCase()) ?? text;
    }
    setBusy(true);
    setError("");
    try {
      await workspaceRequest(row.id ? "/resources/" + row.id : "/resources", row.id ? "PATCH" : "POST", {
        kind,
        version: row.version,
        name: fields.name,
        active: !row.id || !!fields.active,
        details: {
          ...fields,
          driver: !!fields.driver,
          sites: sites.filter((s) => s.site || s.contact || s.phone),
        },
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <FormDialog
      title={(row.id ? "Edit " : "Add ") + labels[kind].toLowerCase()}
      busy={busy}
      onClose={close}
      closeLabel="Close editor"
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <FormField label="Name">
            <Input required autoFocus name="name" maxLength={160} defaultValue={row.name} />
          </FormField>
          {kind === "person" && (
            <>
              <FormField label="Position">
                <Input
                  list={listId}
                  autoComplete="off"
                  name="position"
                  maxLength={160}
                  defaultValue={d.position}
                />
              </FormField>
              <FormField label="Skills">
                <Textarea rows={3} name="skills" maxLength={300} defaultValue={d.skills} />
              </FormField>
              <Label className="flex min-h-9 items-center gap-3">
                <Switch name="driver" defaultChecked={d.driver} disabled={busy} />
                Can drive
              </Label>
              <FormField label="Linked member (optional)">
                <NativeSelect name="member" defaultValue={d.member || ""}>
                  <option value="">No account</option>
                  {directory.members
                    .filter((m) => m.active || m.id === d.member)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </NativeSelect>
              </FormField>
            </>
          )}
          {kind === "vehicle" && (
            <>
              <FormField label="Plate number">
                <Input required name="plate" maxLength={40} defaultValue={d.plate} />
              </FormField>
              <FormField label="Vehicle type">
                <Input list={listId} autoComplete="off" name="type" maxLength={160} defaultValue={d.type} />
              </FormField>
            </>
          )}
          {kind === "client" && (
            <>
              <FormField label="Email">
                <Input type="email" name="email" maxLength={254} defaultValue={d.email} />
              </FormField>
              {sites.map((site, i) => (
                <div key={i} className="space-y-3 rounded-md border border-border p-3">
                  {(["site", "contact", "phone"] as const).map((k) => (
                    <FormField
                      key={k}
                      label={{ site: "Site address", contact: "Contact person", phone: "Phone" }[k]}
                    >
                      <Input
                        type={k === "phone" ? "tel" : "text"}
                        maxLength={{ site: 500, contact: 160, phone: 60 }[k]}
                        value={site[k]}
                        onChange={(e) =>
                          setSites(sites.map((s, j) => (j === i ? { ...site, [k]: e.target.value } : s)))
                        }
                      />
                    </FormField>
                  ))}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={"Remove site " + (i + 1)}
                    aria-label={"Remove site " + (i + 1)}
                    onClick={() => {
                      if (
                        !Object.values(site).some(Boolean) ||
                        window.confirm("Remove this site when you save?")
                      )
                        setSites(sites.filter((_, j) => i !== j));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                disabled={sites.length >= 30}
                onClick={() => setSites([...sites, emptySite])}
              >
                Add site
              </Button>
            </>
          )}
          <FormField label="Notes">
            <Textarea name="notes" maxLength={500} defaultValue={d.notes} />
          </FormField>
          {kind !== "client" && choices}
          {row.id && (
            <Label className="flex min-h-9 items-center gap-3">
              <Switch name="active" defaultChecked={row.active} disabled={busy} />
              Active
            </Label>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </fieldset>
        <FormDialogFooter>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
