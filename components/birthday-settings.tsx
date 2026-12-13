"use client";

import { useState, type FormEvent } from "react";
import { Cake } from "lucide-react";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/native-select";
import { Checkbox } from "./ui/checkbox";
import { FormField } from "./form-field";

export type BirthdayProfile = { birthday_month: number | null; birthday_day: number | null; share_birthday: boolean; version: number };
export function BirthdaySettings({ initial }: { initial: BirthdayProfile }) {
  const [profile, setProfile] = useState(initial);
  const [month, setMonth] = useState(String(initial.birthday_month || ""));
  const [day, setDay] = useState(String(initial.birthday_day || ""));
  const [share, setShare] = useState(initial.share_birthday);
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const days = month ? new Date(Date.UTC(2000, Number(month), 0)).getUTCDate() : 31;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending) return;
    if (Boolean(month) !== Boolean(day)) { setError("Choose both birthday month and day, or leave both blank."); return; }
    setPending(true); setError(""); setSaved(false);
    try {
      const response = await fetch("/api/account/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ birthdayMonth: month ? Number(month) : null, birthdayDay: day ? Number(day) : null, shareBirthday: share, version: profile.version }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.message || "Unable to save birthday.");
      setProfile(result); setSaved(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save birthday."); } finally { setPending(false); }
  }
  return <section aria-label="Birthday settings" className="space-y-4 rounded-xl border border-border bg-card p-5 text-card-foreground">
    <h2 className="flex items-center gap-2 font-semibold"><Cake aria-hidden="true" className="size-4" />Birthday</h2>
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={pending} className="grid max-w-md grid-cols-2 gap-4">
        <FormField label="Month"><NativeSelect name="birthdayMonth" required={!!month || !!day} value={month} onChange={event => { setMonth(event.target.value); if (!event.target.value) setDay(""); else if (Number(day) > new Date(Date.UTC(2000, Number(event.target.value), 0)).getUTCDate()) setDay(""); setSaved(false); }}><option value="">None</option>{Array.from({ length: 12 }, (_, index) => <option key={index} value={index + 1}>{new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000,index,1)))}</option>)}</NativeSelect></FormField>
        <FormField label="Day"><NativeSelect name="birthdayDay" required={!!month || !!day} value={day} onChange={event => { setDay(event.target.value); setSaved(false); }}><option value="">None</option>{Array.from({ length: days }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}</NativeSelect></FormField>
      </fieldset>
      <label className="flex min-h-9 items-center gap-2 text-sm"><Checkbox checked={share} disabled={pending} onChange={event => { setShare(event.target.checked); setSaved(false); }} />Show on company calendars</label>
      <p className="text-xs text-muted-foreground">Month and day only. No birth year or age is stored.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {saved && <p role="status" className="text-sm text-status-success">Birthday saved.</p>}
      <Button type="submit" pending={pending}>Save birthday</Button>
    </form>
  </section>;
}
