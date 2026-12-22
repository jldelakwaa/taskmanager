"use client";

import { useId, useState, type FormEvent } from "react";
import { UserRound } from "lucide-react";
import { emptySite, type Resource, type Site } from "@/lib/dispatch";
import { workspaceRequest } from "@/lib/workspace-client";
import { useWorkspaceData } from "./workspace-data";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Switch } from "./ui/switch";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { SearchPicker } from "./ui/search-picker";
import { Textarea } from "./ui/textarea";

import dynamic from "next/dynamic";
import { RichTextLoading } from "./rich-text-loading";
const RichTextEditor = dynamic(() => import("./rich-text-editor").then((m) => m.RichTextEditor), {
  loading: () => <RichTextLoading label="skills" />,
  ssr: false,
});
const labels = { person: "Worker", vehicle: "Vehicle", client: "Client" } as const;

// Format common plates as they are typed. Keep custom fleet identifiers editable.
function plateMask(value: string) {
  const upper = value.toUpperCase();
  return upper.replace(/^([A-Z]{3})[ -]*(\d{1,4})$/, "$1 $2");
}

// Group Philippine mobile numbers only. Keep landlines, extensions and other formats intact.
function formatClientPhone(value: string) {
  const compact = value.replace(/[ ()-]/g, "");
  const match = compact.match(/^(0|\+63)(9\d{0,9})$/);
  if (!match) return value;
  const [, prefix, number] = match;
  return (
    (prefix === "0" ? "0" : "+63 ") +
    [number.slice(0, 3), number.slice(3, 6), number.slice(6)].filter(Boolean).join(" ")
  );
}

export function ResourceDialog({
  row,
  resources,
  close,
  saved,
}: {
  resources: Resource[];
  row: Resource;
  close: () => void;
  saved: (id: string, name: string, sites: Site[]) => void;
}) {
  const { directory } = useWorkspaceData();
  const { kind, details: d } = row;
  const [skills, setSkills] = useState(d.skills || "");
  const [skillsDoc, setSkillsDoc] = useState(d.skillsDoc || null);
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
  const [sites, setSites] = useState(d.sites?.length ? d.sites : [emptySite]);
  function updateSite(index: number, patch: Partial<Site>) {
    setSites((rows) => rows.map((site, i) => (i === index ? { ...site, ...patch } : site)));
  }
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (kind === "person" && skills.trim().length > 300) {
      setError("Keep skills within 300 characters.");
      return;
    }
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (kind !== "client") {
      const text = clean(String(fields[key] || ""));
      fields[key] = suggestions.get(text.toLowerCase()) ?? text;
    }
    setBusy(true);
    setError("");
    try {
      const savedSites = sites
        .filter((s) => s.site.trim() || s.contact.trim() || s.phone.trim())
        .map((s) => ({ site: s.site.trim(), contact: s.contact.trim(), phone: s.phone.trim() }));
      const result = await workspaceRequest<{ id: string }>(
        row.id ? "/resources/" + row.id : "/resources",
        row.id ? "PATCH" : "POST",
        {
          kind,
          version: row.version,
          name: fields.name,
          active: !row.id || !!fields.active,
          details: {
            ...fields,
            ...(kind === "person" ? { skills, skillsDoc } : {}),
            driver: !!fields.driver,
            sites: savedSites,
          },
        },
      );
      saved(result.id, String(fields.name).trim(), savedSites);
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
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <FormField label="Position">
                  <Input
                    list={listId}
                    autoComplete="off"
                    name="position"
                    maxLength={160}
                    defaultValue={d.position}
                  />
                </FormField>
                <Label className="flex min-h-10 items-center gap-2 whitespace-nowrap">
                  <Switch name="driver" defaultChecked={d.driver} disabled={busy} />
                  Can drive
                </Label>
              </div>
              <FormField label="Skills">
                <RichTextEditor
                  label="Skills"
                  doc={skillsDoc}
                  text={skills}
                  disabled={busy}
                  onChange={(doc, text) => {
                    setSkillsDoc(doc);
                    setSkills(text);
                  }}
                />
              </FormField>
            </>
          )}
          {kind === "vehicle" && (
            <>
              <FormField label="Plate number" description="ABC 123 or ABC 1234">
                <Input
                  required
                  name="plate"
                  placeholder="ABC 1234"
                  autoCapitalize="characters"
                  maxLength={40}
                  defaultValue={d.plate}
                  onChange={(e) => {
                    const input = e.currentTarget,
                      value = input.value,
                      caret = input.selectionStart ?? value.length;
                    const formatted = plateMask(value);
                    if (formatted !== value) {
                      input.value = formatted;
                      const next = caret + formatted.length - value.length;
                      input.setSelectionRange(next, next);
                    }
                  }}
                />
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
                <div key={i} className="space-y-3">
                  {sites.length > 1 && (
                    <h3 className="border-t border-border pt-3 text-sm font-medium">Site {i + 1}</h3>
                  )}
                  <FormField label="Site address">
                    <Textarea
                      rows={3}
                      maxLength={500}
                      autoComplete="street-address"
                      value={site.site}
                      onChange={(e) => updateSite(i, { site: e.target.value })}
                      className="min-h-20 resize-y"
                    />
                  </FormField>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <FormField label="Contact person">
                      <Input
                        maxLength={160}
                        value={site.contact}
                        onChange={(e) => updateSite(i, { contact: e.target.value })}
                      />
                    </FormField>
                    <FormField label="Phone number">
                      <Input
                        type="tel"
                        autoComplete="tel"
                        maxLength={60}
                        placeholder="09XX XXX XXXX"
                        value={site.phone}
                        onChange={(e) => {
                          const input = e.currentTarget;
                          const raw = input.value,
                            caret = input.selectionStart ?? raw.length;
                          const formatted = formatClientPhone(raw);
                          if (formatted !== raw) {
                            const digits = raw.slice(0, caret).replace(/\D/g, "").length;
                            let n = 0,
                              pos = 0;
                            while (pos < formatted.length && n < digits) if (/\d/.test(formatted[pos++])) n++;
                            input.value = formatted;
                            input.setSelectionRange(pos, pos);
                          }
                          updateSite(i, { phone: formatted });
                        }}
                      />
                    </FormField>
                  </div>
                </div>
              ))}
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
        <FormDialogFooter spread={kind === "person"}>
          {kind === "person" && (
            <FormField label="Linked member" variant="footer">
              <SearchPicker
                compact
                icon={<UserRound aria-hidden className="size-3.5 shrink-0" />}
                name="member"
                aria-label="Linked member"
                title="Choose a linked member"
                searchLabel="Search members"
                closeLabel="Close member picker"
                noneLabel="No account"
                disabled={busy}
                defaultValue={d.member || ""}
                options={directory.members
                  .filter((m) => m.active || m.id === d.member)
                  .map((m) => ({ value: m.id, label: m.name }))}
              />
            </FormField>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
