"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { workspaceToday } from "@/lib/workspace-client";
import { useSearchParams } from "next/navigation";
import { Pencil, Plus, Search, UserRoundCheck, UserRoundMinus, Users } from "lucide-react";
import type { Member } from "@/lib/workspace-directory";
import { useWorkspaceData } from "./workspace-data";
import { AccountRequests } from "./account-requests";
import { CompanySettings } from "./company-settings";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

export function TeamPanel({ onEdit, onToggle, error }: {
  onEdit: (member: Member | null) => void;
  onToggle: (member: Member) => Promise<boolean>;
  error: string;
}) {
  const params = useSearchParams();
  const { directory, remote, saving, summaryFor, ensureMonth } = useWorkspaceData();
  const month=workspaceToday(directory.settings.timezone).slice(0,7);
  useEffect(() => {void ensureMonth(month);},[month,ensureMonth]);
  const summary=summaryFor(month);
  const [tab, setTab] = useState(params.get("tab") === "access" ? "access" : "members");
  const [visited, setVisited] = useState(() => new Set(["members", ...(params.get("tab") === "access" ? ["access"] : [])]));
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [confirmMember, setConfirmMember] = useState<Member | null>(null);
  const [attempted, setAttempted] = useState(false);
  const members = directory.members.filter(member =>
    (role === "all" || member.accessRole === role) &&
    `${member.name} ${member.email} ${member.role}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const memberContent = <section aria-label="Members" className="min-w-0 space-y-4 text-sm text-foreground">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-muted-foreground" role="status">{members.length} {members.length === 1 ? "member" : "members"}</p>
      <Button disabled={saving} onClick={() => onEdit(null)}><Plus aria-hidden="true" />{remote ? "Add member" : "Add sample member"}</Button>
    </div>
    <div className="flex flex-wrap gap-3">
      <div className="relative min-w-0 flex-1 basis-56">
        <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
        <Input aria-label="Search members" placeholder="Search name or email…" className="bg-card pl-9" value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="w-full sm:w-48"><NativeSelect aria-label="Filter by role" className="bg-card" value={role} onChange={event => setRole(event.target.value)}>
        <option value="all">All roles</option><option value="Admin">Company Admin</option><option value="Member">Member</option>
      </NativeSelect></div>
    </div>
    <div className="overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
      <Table className="min-w-[740px]" containerProps={{ role: "region", "aria-label": "Members table", tabIndex: 0 }}>
        <TableHeader><TableRow className="border-border">
          {["Member", "Role", "Status", "Assigned tasks"].map(label => <TableHead key={label} scope="col" className="px-4 text-shell-header-foreground">{label}</TableHead>)}
          <TableHead scope="col" className="sticky right-0 bg-shell-header px-4 text-shell-header-foreground">Actions</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {members.map(member => <TableRow key={member.id} className="border-border">
            <TableCell className="min-w-60 max-w-sm whitespace-normal p-4 wrap-anywhere">
              <div className="flex items-center gap-3">
                <Avatar aria-hidden="true"><AvatarFallback className="bg-secondary text-secondary-foreground">{member.initials}</AvatarFallback></Avatar>
                <div className="min-w-0"><strong className="font-medium">{member.name}</strong><p className="mt-1 text-xs text-muted-foreground">{member.email}</p></div>
              </div>
            </TableCell>
            <TableCell className="p-4"><Badge variant="secondary">{member.accessRole === "Admin" ? "Company Admin" : "Member"}</Badge></TableCell>
            <TableCell className="p-4"><Badge variant="outline">{member.active ? "Active" : "Inactive"}</Badge></TableCell>
            <TableCell className="p-4 tabular-nums">{remote ? <Button variant="link" className="h-8 px-0" asChild><Link prefetch={false} href={`/tasks?view=table&user=${encodeURIComponent(member.id)}&month=${month}`} aria-label={`View tasks for ${member.name}`} title={`View tasks for ${member.name}`}>{summary ? summary.members[member.id]?.total || 0 : "—"}</Link></Button> : summary?.members[member.id]?.total || 0}</TableCell>
            <TableCell className="sticky right-0 bg-card p-3"><div className="flex justify-end gap-1">
              {!remote && <Button variant="ghost" size="icon" aria-label={`Edit ${member.name}`} title={`Edit ${member.name}`} disabled={saving} onClick={() => onEdit(member)}><Pencil aria-hidden="true" /></Button>}
              <Button variant="ghost" size="icon" aria-label={`${member.active ? "Deactivate" : "Reactivate"} ${member.name}`} title={`${member.active ? "Deactivate" : "Reactivate"} ${member.name}`} disabled={saving || member.accessRole === "Admin"} onClick={() => {
                if (member.active) { setAttempted(false); setConfirmMember(member); }
                else void onToggle(member);
              }}>{member.active ? <UserRoundMinus aria-hidden="true" /> : <UserRoundCheck aria-hidden="true" />}</Button>
            </div></TableCell>
          </TableRow>)}
          {!members.length && <TableRow><TableCell colSpan={5} className="h-40 p-6 text-center"><Users aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">No matching members</h3></TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
    {directory.members.some(member => member.accessRole === "Admin") && <p className="text-xs text-muted-foreground">Change the Company Admin in Settings.</p>}
  </section>;

  return <>
    {remote ? <Tabs value={tab} onValueChange={next => { setTab(next); setVisited(previous => new Set([...previous, next])); }} className="min-w-0 gap-5">
      <div className="overflow-x-auto p-1"><TabsList aria-label="Team management" className="h-10">
        <TabsTrigger value="members">Members</TabsTrigger><TabsTrigger value="invitations">Invitations</TabsTrigger><TabsTrigger value="access">Account access</TabsTrigger>
      </TabsList></div>
      {/* Mount a panel on its first visit, then retain drafts and filters when hidden. */}
      <TabsContent value="members" forceMount hidden={tab !== "members"} className="min-w-0">{memberContent}</TabsContent>
      <TabsContent value="invitations" forceMount hidden={tab !== "invitations"} className="min-w-0">{visited.has("invitations") && <CompanySettings />}</TabsContent>
      <TabsContent value="access" forceMount hidden={tab !== "access"} className="min-w-0">{visited.has("access") && <AccountRequests />}</TabsContent>
    </Tabs> : memberContent}
    {confirmMember && <FormDialog title="Deactivate member" closeLabel="Close member deactivation" busy={saving} onClose={() => setConfirmMember(null)}>
      <p className="text-sm leading-relaxed">Deactivate <strong>{confirmMember.name}</strong>? {remote ? "Their company access will be removed and their sessions revoked. Existing tasks and history will be preserved." : "This changes the sample member only. Real account access is unchanged."}</p>
      {attempted && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <FormDialogFooter><Button variant="destructive" disabled={saving} aria-busy={saving} onClick={async () => { setAttempted(true); if (await onToggle(confirmMember)) setConfirmMember(null); }}>Confirm deactivation</Button></FormDialogFooter>
    </FormDialog>}
  </>;
}
