"use client";

import { useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { emptySite, type Resource } from "@/lib/dispatch";
import { workspaceRequest, workspaceToday } from "@/lib/workspace-client";
import { useSchedule } from "./use-schedule";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={kind}
          onValueChange={(v) => {
            setKind(v as Kind);
            setQuery("");
          }}
        >
          <TabsList>
            <TabsTrigger value="person">Manpower</TabsTrigger>
            <TabsTrigger value="vehicle">Vehicles</TabsTrigger>
            <TabsTrigger value="client">Clients</TabsTrigger>
          </TabsList>
        </Tabs>
        <CreateButton
          disabled={!data}
          item={labels[kind]}
          onClick={() =>
            setEditing({ id: "", version: 0, name: "", active: true, kind, details: { notes: "" } })
          }
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Workers can be scheduled without a sign-in. Manage account access in Team.
      </p>
      <Input
        aria-label="Search directory"
        placeholder="Search directory"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error ? (
        <p role="alert">
          {error} <Button onClick={reload}>Retry</Button>
        </p>
      ) : !rows ? (
        <p role="status">Loading directory…</p>
      ) : !rows.length ? (
        <p className="text-sm text-muted-foreground">{query ? "No matches." : "No entries yet."}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {rows.map((r) => {
            const d = r.details,
              action = "Edit " + r.name;
            return (
              <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">
                    {r.name}
                    {!r.active && " (Inactive)"}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[
                      d.position,
                      d.skills,
                      d.driver && "Driver",
                      d.plate,
                      d.type,
                      d.email,
                      ...(d.sites || []).map((s) => [s.site, s.contact, s.phone].filter(Boolean).join(", ")),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  title={action}
                  aria-label={action}
                  onClick={() => setEditing(r)}
                >
                  <Pencil />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <ResourceDialog
          row={editing}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function ResourceDialog({ row, close, saved }: { row: Resource; close: () => void; saved: () => void }) {
  const { directory } = useWorkspaceData();
  const { kind, details: d } = row;
  const [sites, setSites] = useState(d.sites || [emptySite]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await workspaceRequest(row.id ? "/resources/" + row.id : "/resources", row.id ? "PATCH" : "POST", {
        kind,
        version: row.version,
        name: fields.name,
        active: !!fields.active,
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
      closeLabel="Close directory editor"
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <FormField label="Name">
            <Input required autoFocus name="name" maxLength={160} defaultValue={row.name} />
          </FormField>
          {kind === "person" && (
            <>
              <FormField label="Position">
                <Input name="position" maxLength={160} defaultValue={d.position} />
              </FormField>
              <FormField label="Skills">
                <Input name="skills" maxLength={300} defaultValue={d.skills} />
              </FormField>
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
              <label className="flex items-center gap-2 text-sm">
                <Checkbox name="driver" defaultChecked={d.driver} />
                Can drive
              </label>
            </>
          )}
          {kind === "vehicle" && (
            <>
              <FormField label="Plate number">
                <Input required name="plate" maxLength={40} defaultValue={d.plate} />
              </FormField>
              <FormField label="Vehicle type">
                <Input name="type" maxLength={160} defaultValue={d.type} />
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
          <label className="flex items-center gap-2 text-sm">
            <Checkbox name="active" defaultChecked={row.active} />
            Active
          </label>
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
