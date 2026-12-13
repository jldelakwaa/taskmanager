"use client";
import { useState } from "react";
import { Cake } from "lucide-react";
import type { Member } from "@/lib/workspace-directory";
import { FormDialog } from "./form-dialog";
import { Button } from "./ui/button";

export { birthdaysOnDate } from "@/lib/birthdays";
export function BirthdaySummary({ members, date }: { members: Member[]; date: string }) {
  const [open, setOpen] = useState(false);
  if (!members.length) return null;
  return <>
    <Button type="button" variant="secondary" className="h-6 w-full min-w-0 justify-start gap-1 overflow-hidden border border-task-purple-border bg-task-purple-bg px-1 text-xs text-task-purple-fg" aria-label={`Birthdays for ${date}: ${members.map(member => member.name).join(", ")}`} title={members.map(member => `${member.name}'s birthday`).join(", ")} onClick={() => setOpen(true)}><Cake aria-hidden="true" className="size-3 shrink-0" /><span className="truncate">{members[0].name}{members.length > 1 ? ` +${members.length-1}` : ""}</span></Button>
    {open && <FormDialog title="Birthdays" closeLabel="Close birthdays" onClose={() => setOpen(false)}><p className="mb-4 text-sm text-muted-foreground">{new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T12:00:00Z"))}</p><ul className="space-y-3">{members.map(member => <li key={member.id} className="flex items-center gap-2 text-sm"><Cake aria-hidden="true" className="size-4 text-task-purple-solid" />{member.name}</li>)}</ul></FormDialog>}
  </>;
}
