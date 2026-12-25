"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { companyRequest } from "@/lib/company-client";
import { useWorkspaceData } from "./workspace-data";
import { Copy, Link2, MailPlus, RefreshCw, X } from "lucide-react";
import { FormField } from "./form-field";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { ContentLoading } from "./loading-state";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { CreateButton } from "./ui/create-button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
type Invite = {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};
type Page = { items: Invite[]; nextCursor: string | null };
export function CompanySettings({
  section = "invitations",embedded=false,
}: {
  section?: "invitations" | "ownership";embedded?:boolean;
}) {
  const { directory, userId, refresh } = useWorkspaceData();
  const candidates = directory.members.filter(member => member.active && member.id !== userId);
  const eligible = candidates.filter(member => member.ownerEligibility === "eligible");
  const unverified = candidates.filter(member => member.ownerEligibility === "unverified");
  const [invitationDialog,setInvitationDialog]=useState<"create"|"result"|null>(null);
  const [inviteEmail,setInviteEmail]=useState("");
  const [invitedEmail,setInvitedEmail]=useState("");
  const [inviteError,setInviteError]=useState("");
  const [refreshingInvites,setRefreshingInvites]=useState(false);
  const mutationBusy=useRef(false),listGeneration=useRef(0);
  const [loading, setLoading] = useState(section === "invitations");
  const [revoking, setRevoking] = useState<Invite | null>(null);
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [link, setLink] = useState(""),
    [notice, setNotice] = useState(""),
    [owner, setOwner] = useState(""),
    [confirm, setConfirm] = useState(false);
  async function load(cursor?: string) {
    const generation=++listGeneration.current;
    const next = await companyRequest<Page>(
      `/invitations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    if(generation!==listGeneration.current)return;
    setPage((previous) => ({
      ...next,
      items: cursor ? [...previous.items, ...next.items] : next.items,
    }));
  }
  useEffect(() => {
    let active = true;
    const generation=++listGeneration.current;
    if (section === "ownership") return;
    companyRequest<Page>("/invitations")
      .then((data) => {
        if (active && generation===listGeneration.current) setPage(data);
      })
      .catch((cause) => {
        if (active && generation===listGeneration.current) setError(cause.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
    };
  }, [section]);
  async function action(path: string, body: unknown) {
    if (mutationBusy.current) return false;
    mutationBusy.current=true;setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await companyRequest<{ path?: string }>(
        path,
        "POST",
        body,
      );
      if (result.path) {
        setLink(window.location.origin + result.path);
        setNotice(
          "Invitation created. Copy the link and share it privately with the invited person.",
        );
      } else {
        if (path === "/transfer-owner") {
          window.location.replace("/enter?context=company");
          return true;
        }
        setNotice("Company access updated.");
        setConfirm(false);
        await refresh();
      }
      if (section === "invitations") await load();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save.");
      return false;
    } finally {
      mutationBusy.current=false;setBusy(false);
    }
  }
  async function refreshInvitations(cursor?:string){
    setRefreshingInvites(true);setError("");
    try{await load(cursor);}catch(cause){setError(cause instanceof Error ? cause.message : "Unable to load invitations.");}
    finally{setRefreshingInvites(false);}
  }
  async function invite(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(mutationBusy.current)return;
    mutationBusy.current=true;setBusy(true);setInviteError("");
    const email=inviteEmail.trim();
    try{
      const result=await companyRequest<{path:string}>("/invitations","POST",{email,role:"Member"});
      setLink(window.location.origin+result.path);setInvitedEmail(email);setInviteEmail("");setInvitationDialog("result");setNotice("");
      // A list refresh failure must never turn a confirmed invitation into a failed creation.
      void refreshInvitations();
    }catch(cause){setInviteError(cause instanceof Error ? cause.message : "Unable to create invitation.");}
    finally{mutationBusy.current=false;setBusy(false);}
  }
  function closeInvitation(){setInvitationDialog(null);requestAnimationFrame(()=>document.querySelector<HTMLElement>("[data-invitation-create]")?.focus());}
  async function copyInvitation(){
    try{await navigator.clipboard.writeText(link);setNotice("Invitation link copied.");}
    catch{setNotice("Select the invitation link and copy it manually.");}
  }
  return (
    <section className={embedded ? "min-w-0 space-y-4 text-sm text-card-foreground" : "min-w-0 space-y-4 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground sm:p-4"} aria-label={section === "ownership" ? "Company ownership" : "Company invitations"} aria-busy={busy || loading}>
      {section === "invitations" && <>
        <h2 className="sr-only">Invitations</h2>
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Invitation actions">
          <Badge variant="secondary" className="max-w-full truncate" title={`Company code: ${directory.settings.slug}`}>{directory.settings.slug}</Badge>
          <span className="text-xs text-muted-foreground">{page.items.length} {page.items.length===1 ? "invitation" : "invitations"}</span>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            {link && <Button type="button" variant="ghost" size="icon" aria-label="View latest invitation" title="View latest invitation" disabled={busy} onClick={()=>{setNotice("");setInvitationDialog("result");}}><Link2 aria-hidden="true" /></Button>}
            <Button type="button" variant="ghost" size="icon" aria-label="Refresh invitations" title="Refresh invitations" disabled={busy || loading || refreshingInvites} onClick={()=>void refreshInvitations()}><RefreshCw aria-hidden="true" className={loading || refreshingInvites ? "motion-safe:animate-spin" : ""} /></Button>
            <CreateButton item="Invitation" label="Create invitation" data-invitation-create disabled={busy} onClick={()=>{setInviteError("");setInvitationDialog("create");}} />
          </div>
        </div>
        {error && !revoking && <p role="alert" className="text-destructive">{error}</p>}
        {notice && !invitationDialog && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        {loading ? <ContentLoading label="Loading invitations…" /> : !page.items.length ? <p className="py-6 text-center text-muted-foreground">No invitations yet.</p> :
          <div className="overflow-hidden rounded-lg border border-border">
            <Table className="min-w-[560px]" containerProps={{ role: "region", "aria-label": "Invitations table", tabIndex: 0 }}>
              <TableHeader><TableRow className="border-border"><TableHead scope="col" className="px-4">Invited email</TableHead><TableHead scope="col" className="px-4">Role</TableHead><TableHead scope="col" className="px-4">Status</TableHead><TableHead scope="col" className="sticky right-0 bg-shell-header px-4">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{page.items.map(invitation => {
                const status = invitation.accepted_at ? "Accepted" : invitation.revoked_at ? "Revoked" : new Date(invitation.expires_at) < new Date() ? "Expired" : "Pending";
                return <TableRow key={invitation.id} className="border-border">
                  <TableCell className="min-w-56 max-w-sm whitespace-normal p-4 wrap-anywhere">{invitation.email}</TableCell>
                  <TableCell className="p-4">{invitation.role === "Admin" ? "Company Admin" : "Member"}</TableCell>
                  <TableCell className="p-4"><Badge variant={status==="Accepted" ? "done" : status==="Pending" ? "progress" : status==="Expired" ? "hold" : "secondary"}>{status}</Badge></TableCell>
                  <TableCell className="sticky right-0 bg-card p-3">{!invitation.accepted_at && !invitation.revoked_at && <Button variant="ghost" size="icon" aria-label={`Revoke invitation for ${invitation.email}`} title={`Revoke invitation for ${invitation.email}`} disabled={busy} onClick={() => { setError(""); setRevoking(invitation); }}><X aria-hidden="true" /></Button>}</TableCell>
                </TableRow>;
              })}</TableBody>
            </Table>
          </div>}
        {page.nextCursor && <Button variant="outline" pending={refreshingInvites} pendingLabel="Loading…" disabled={busy} onClick={()=>void refreshInvitations(page.nextCursor!)}>Load more invitations</Button>}
      </>}
      {section === "ownership" && directory.settings.ownerUserId === userId && <div className="space-y-4">
        <h2 className="text-lg font-semibold">Company ownership</h2>
        <p className="leading-relaxed text-muted-foreground">Choose an active member with a verified email address.</p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <FormField label="New company owner"><NativeSelect aria-label="New company owner" value={owner} disabled={busy || !eligible.length} onChange={event => { setOwner(event.target.value); setConfirm(false); }}>
          <option value="">{eligible.length ? "Choose an active member" : "No eligible members"}</option>
          {eligible.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </NativeSelect></FormField>
        {!!unverified.length && <p className="text-sm text-muted-foreground wrap-anywhere">Email verification required for {unverified.map(member => member.name).join(", ")}.</p>}
        {candidates.some(member => member.ownerEligibility === "platform") && <p className="text-sm text-muted-foreground">Platform Admin accounts cannot own a company.</p>}
        {confirm && eligible.some(member => member.id === owner) ? <>
          <p className="leading-relaxed">Replace yourself as Company Admin? The selected member will become the owner and sole administrator. You will become a Member.</p>
          <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={busy} aria-busy={busy} onClick={() => void action("/transfer-owner", { userId: owner, version: directory.settings.version })}>Confirm ownership transfer</Button><Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel transfer</Button></div>
        </> : <Button variant="outline" disabled={busy || !eligible.some(member => member.id === owner)} onClick={() => setConfirm(true)}>Transfer ownership</Button>}
      </div>}
      {invitationDialog && <FormDialog title={invitationDialog==="create" ? "Create invitation" : "Invitation created"} closeLabel="Close invitation" busy={busy} fallbackFocus={()=>document.querySelector<HTMLElement>("[data-invitation-create]")} onClose={closeInvitation} className="sm:max-w-lg">
        {invitationDialog==="create" ? <form onSubmit={invite} className="space-y-4">
          <FormField label="Invited email"><Input name="email" type="email" required autoFocus maxLength={254} disabled={busy} value={inviteEmail} onChange={event=>setInviteEmail(event.target.value)} /></FormField>
          <p className="text-xs text-muted-foreground">Member access · Expires in 7 days</p>
          {inviteError && <p role="alert" className="text-sm text-destructive">{inviteError}</p>}
          <FormDialogFooter><Button type="submit" pending={busy} pendingLabel="Creating…"><MailPlus aria-hidden="true" />Create invitation</Button></FormDialogFooter>
        </form> : <div className="space-y-4">
          <p className="text-sm wrap-anywhere">Share this link privately with <strong>{invitedEmail}</strong>.</p>
          <FormField label="Invitation link"><Input aria-label="Invitation link" autoFocus readOnly value={link} onFocus={event=>event.target.select()} /></FormField>
          {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
          <FormDialogFooter spread><Button variant="ghost" size="icon" type="button" aria-label="Copy invitation link" title="Copy invitation link" onClick={()=>void copyInvitation()}><Copy aria-hidden="true" /></Button><Button type="button" onClick={closeInvitation}>Done</Button></FormDialogFooter>
        </div>}
      </FormDialog>}
      {revoking && <FormDialog title="Revoke invitation" closeLabel="Close invitation revocation" busy={busy} onClose={() => setRevoking(null)}>
        <p className="text-sm leading-relaxed wrap-anywhere">Revoke the invitation for <strong>{revoking.email}</strong>? This link will no longer grant access.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <FormDialogFooter><Button variant="destructive" disabled={busy} aria-busy={busy} onClick={async () => { if (await action(`/invitations/${revoking.id}/revoke`, {})) setRevoking(null); }}>Confirm revocation</Button></FormDialogFooter>
      </FormDialog>}
    </section>
  );
}
