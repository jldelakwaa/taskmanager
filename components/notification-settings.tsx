"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import { workspaceRequest } from "@/lib/workspace-client";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";

export function NotificationFields({ enabled, due, disabled, onEnabled, onDue }: {
  enabled: boolean;
  due: boolean;
  disabled: boolean;
  onEnabled: (value: boolean) => void;
  onDue: (value: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      <Label className="flex items-center gap-2">
        <Checkbox checked={enabled} disabled={disabled} onChange={event => onEnabled(event.target.checked)} />
        Task notifications
      </Label>
      <Label className="flex items-center gap-2">
        <Checkbox checked={due} disabled={!enabled || disabled} onChange={event => onDue(event.target.checked)} />
        Due today or tomorrow
      </Label>
    </div>
  );
}

export type CompanyPreferences = {
  id: string;
  name: string;
  timezone: string;
  enabled: boolean;
  due_reminders: boolean;
};

export function NotificationSettings({ company }: { company: CompanyPreferences }) {
  const [enabled, setEnabled] = useState(company.enabled);
  const [due, setDue] = useState(company.due_reminders);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save() {
    if (pending) return;
    setPending(true);
    setError("");
    setSaved(false);
    try {
      await workspaceRequest("/notifications", "PATCH", { enabled, dueReminders: due }, undefined, company.id);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save notifications.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
      <h2 className="flex items-center gap-2 font-semibold"><Bell aria-hidden="true" className="size-5 text-primary" />Notifications</h2>
      <p className="text-sm text-muted-foreground wrap-anywhere">In-app alerts for {company.name} · {company.timezone}</p>
      <NotificationFields enabled={enabled} due={due} disabled={pending}
        onEnabled={value => { setEnabled(value); setSaved(false); }}
        onDue={value => { setDue(value); setSaved(false); }} />
      <div className="flex justify-end border-t pt-4"><Button type="button" disabled={pending} pending={pending} onClick={save}>Save changes</Button></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {saved && <p role="status" className="text-sm text-status-success">Notification preferences saved.</p>}
    </section>
  );
}
