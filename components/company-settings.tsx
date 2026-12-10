"use client";
import { useEffect, useState, type FormEvent } from "react";
import { companyRequest } from "@/lib/company-client";
import { useWorkspaceData } from "./workspace-data";
import { Copy, RefreshCw, X } from "lucide-react";
import { FormField } from "./form-field";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { ContentLoading } from "./loading-state";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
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
  section = "invitations",
}: {
  section?: "invitations" | "ownership";
}) {
  const { directory, userId, refresh } = useWorkspaceData();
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
    const next = await companyRequest<Page>(
      `/invitations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    setPage((previous) => ({
      ...next,
      items: cursor ? [...previous.items, ...next.items] : next.items,
    }));
  }
  useEffect(() => {
    let active = true;
    if (section === "ownership") return;
    companyRequest<Page>("/invitations")
      .then((data) => {
        if (active) setPage(data);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
    };
  }, [section]);
  async function action(path: string, body: unknown) {
    if (busy) return;
    setBusy(true);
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
      setBusy(false);
    }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action("/invitations", {
      email: form.get("email"),
      role: "Member",
    });
  }
  return (
    <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 text-sm text-card-foreground sm:p-6" aria-label={section === "ownership" ? "Company ownership" : "Company invitations"} aria-busy={busy || loading}>
      {section === "invitations" && <>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2"><h2 className="text-lg font-semibold">Invitations</h2><p className="leading-relaxed text-muted-foreground">Company code: <strong className="text-foreground wrap-anywhere">{directory.settings.slug}</strong>. Share it for access requests, or create a private invitation link. Links expire after seven days.</p></div>
          <Button type="button" variant="ghost" size="icon" aria-label="Refresh invitations" title="Refresh invitations" disabled={busy || loading} onClick={async () => {
            setBusy(true); setError("");
            try { await load(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load invitations."); }
            finally { setBusy(false); }
          }}><RefreshCw aria-hidden="true" /></Button>
        </div>
        {error && !revoking && <p role="alert" className="text-destructive">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-secondary p-3 text-secondary-foreground">{notice}</p>}
        <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-56"><FormField label="Invited email"><Input name="email" type="email" required maxLength={254} disabled={busy} /></FormField></div>
          <Button disabled={busy} aria-busy={busy} type="submit">Create invitation</Button>
        </form>
        {link && <div className="flex items-end gap-2 rounded-lg bg-muted p-3">
          <div className="min-w-0 flex-1"><FormField label="Invitation link"><Input aria-label="Invitation link" readOnly value={link} onFocus={event => event.target.select()} /></FormField></div>
          <Button variant="ghost" size="icon" aria-label="Copy invitation link" title="Copy invitation link" disabled={busy} type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(link); setNotice("Invitation link copied."); }
            catch { setNotice("Select the invitation link and copy it manually."); }
          }}><Copy aria-hidden="true" /></Button>
        </div>}
        {loading ? <ContentLoading label="Loading invitations…" /> : !page.items.length ? <p className="py-6 text-center text-muted-foreground">No invitations yet.</p> :
          <div className="overflow-hidden rounded-lg border border-border">
            <p className="border-b border-border px-4 py-3 text-xs text-muted-foreground sm:hidden">Swipe for invitation details. Actions stay on the right.</p>
            <Table className="min-w-[560px]" containerProps={{ role: "region", "aria-label": "Invitations table", tabIndex: 0 }}>
              <TableHeader className="bg-muted/50"><TableRow className="border-border"><TableHead scope="col" className="px-4">Invited email</TableHead><TableHead scope="col" className="px-4">Role</TableHead><TableHead scope="col" className="px-4">Status</TableHead><TableHead scope="col" className="sticky right-0 bg-card px-4">Actions</TableHead></TableRow></TableHeader>
              <TableBody>{page.items.map(invitation => {
                const status = invitation.accepted_at ? "Accepted" : invitation.revoked_at ? "Revoked" : new Date(invitation.expires_at) < new Date() ? "Expired" : "Pending";
                return <TableRow key={invitation.id} className="border-border">
                  <TableCell className="min-w-56 max-w-sm whitespace-normal p-4 wrap-anywhere">{invitation.email}</TableCell>
                  <TableCell className="p-4">{invitation.role === "Admin" ? "Company Admin" : "Member"}</TableCell>
                  <TableCell className="p-4"><Badge variant="outline">{status}</Badge></TableCell>
                  <TableCell className="sticky right-0 bg-card p-3">{!invitation.accepted_at && !invitation.revoked_at && <Button variant="ghost" size="icon" aria-label={`Revoke invitation for ${invitation.email}`} title={`Revoke invitation for ${invitation.email}`} disabled={busy} onClick={() => { setError(""); setRevoking(invitation); }}><X aria-hidden="true" /></Button>}</TableCell>
                </TableRow>;
              })}</TableBody>
            </Table>
          </div>}
        {page.nextCursor && <Button variant="outline" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await load(page.nextCursor!); } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load invitations."); }
          finally { setBusy(false); }
        }}>Load more invitations</Button>}
      </>}
      {section === "ownership" && directory.settings.ownerUserId === userId && <div className="space-y-4">
        <h2 className="text-lg font-semibold">Company ownership</h2>
        <p className="leading-relaxed text-muted-foreground">Hand over administration to an active member. They become the sole Company Admin and you become a Member.</p>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <FormField label="New company owner"><NativeSelect aria-label="New company owner" value={owner} disabled={busy} onChange={event => { setOwner(event.target.value); setConfirm(false); }}>
          <option value="">Choose an active member</option>
          {directory.members.filter(member => member.active && member.id !== userId).map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </NativeSelect></FormField>
        {confirm ? <>
          <p className="leading-relaxed">Replace yourself as Company Admin? The selected member will become the owner and sole administrator. You will become a Member.</p>
          <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={busy} aria-busy={busy} onClick={() => void action("/transfer-owner", { userId: owner, version: directory.settings.version })}>Confirm ownership transfer</Button><Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel transfer</Button></div>
        </> : <Button variant="outline" disabled={busy || !owner} onClick={() => setConfirm(true)}>Transfer ownership</Button>}
      </div>}
      {revoking && <FormDialog title="Revoke invitation" closeLabel="Close invitation revocation" busy={busy} onClose={() => setRevoking(null)}>
        <p className="text-sm leading-relaxed wrap-anywhere">Revoke the invitation for <strong>{revoking.email}</strong>? This link will no longer grant access.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <FormDialogFooter><Button variant="outline" disabled={busy} onClick={() => setRevoking(null)}>Cancel</Button><Button variant="destructive" disabled={busy} aria-busy={busy} onClick={async () => { if (await action(`/invitations/${revoking.id}/revoke`, {})) setRevoking(null); }}>Confirm revocation</Button></FormDialogFooter>
      </FormDialog>}
    </section>
  );
}
