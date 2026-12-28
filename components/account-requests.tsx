"use client";
import { ContentLoading } from "./loading-state";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";

import { useCallback, useEffect, useRef, useState } from "react";
import { companyRequest } from "@/lib/company-client";
import { X, LoaderCircle, RefreshCw, Search, UserCheck } from "lucide-react";
import { workspaceRequest, WorkspaceRequestError } from "@/lib/workspace-client";
import type { AccessRole } from "@/lib/workspace-directory";
import { useWorkspaceData } from "./workspace-data";

type Account = {
  id: string; name: string; email: string; email_verified: boolean; created_at: string;
  role: AccessRole | null; version: number | null; status: "pending" | "active" | "inactive"; providers: string[];
};
type AccountPage = { items: Account[]; nextCursor: string | null };

export function AccountRequests({embedded=false}:{embedded?:boolean}) {
  const { remote, refresh, directory } = useWorkspaceData();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [rejecting,setRejecting] = useState(false);
  const [draftSearch, setDraftSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const mutationBusy = useRef(false);
  const timezone = directory.settings.timezone || "Asia/Manila";
  const requestPage = useCallback((nextCursor?: string) => {
    const params = new URLSearchParams({ status, search, limit: "20" });
    if (nextCursor) params.set("cursor", nextCursor);
    return workspaceRequest<AccountPage>(`/accounts?${params}`);
  }, [status, search]);
  const load = useCallback(async (nextCursor?: string) => {
    if (!remote) return;
    const current = ++generation.current;
    setLoading(true); setError("");
    try {
      const page = await requestPage(nextCursor);
      if (current !== generation.current) return;
      setAccounts(previous => nextCursor ? [...previous, ...page.items] : page.items);
      setCursor(page.nextCursor);
    } catch (cause) {
      if (current !== generation.current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load account requests.");
      if (!nextCursor || cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setAccounts([]);
    } finally { if (current === generation.current) setLoading(false); }
  }, [remote, requestPage]);

  useEffect(() => {
    if (!remote) return;
    const requestGeneration = generation;
    const current = ++requestGeneration.current;
    requestPage().then(page => {
      if (current !== requestGeneration.current) return;
      setAccounts(page.items); setCursor(page.nextCursor); setError("");
    }).catch(cause => {
      if (current !== requestGeneration.current) return;
      setAccounts([]); setError(cause instanceof Error ? cause.message : "Unable to load account requests.");
    }).finally(() => { if (current === requestGeneration.current) setLoading(false); });
    return () => { requestGeneration.current++; };
  }, [remote, requestPage]);

  async function reject(account: Account) {
    if (mutationBusy.current || loading || !window.confirm("Reject the access request from " + account.name + "?")) return;
    mutationBusy.current = true; setRejecting(true);
    setActivating(account.id); setError(""); setMessage("");
    try {
      await companyRequest("/reject","POST",{userId:account.id});
      setMessage("Access request rejected.");
      await Promise.all([load(),refresh()]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reject this request.");
    } finally { mutationBusy.current = false; setActivating(null); setRejecting(false); }
  }

  async function activate(account: Account) {
    if (mutationBusy.current || loading) return;
    mutationBusy.current = true;
    setActivating(account.id); setError(""); setMessage("");
    try {
      const role = "Member";
      await workspaceRequest(`/members/${encodeURIComponent(account.id)}`, "PUT", {
        role, active: true, ...(account.version === null ? {} : { version: account.version }),
      });
      setAccounts(previous => previous.filter(item => item.id !== account.id));
      setMessage(`${account.name} now has team access as a member.`);
      // Refresh failure must never retry an already committed approval.
      await load();
      await refresh();
    } catch (cause) {
      setError(cause instanceof WorkspaceRequestError && cause.status === 409
        ? "This account was updated by another administrator. Refresh requests before continuing."
        : cause instanceof Error ? cause.message : "Unable to activate this account. Please try again.");
    } finally { mutationBusy.current = false; setActivating(null); }
  }

  useEffect(() => {
    const value = draftSearch.trim();
    if (search === value) return;
    const timer = setTimeout(() => { setLoading(true); setSearch(value); }, 250);
    return () => clearTimeout(timer);
  }, [draftSearch, search]);

  if (!remote) return <section className="rounded-xl border border-border bg-card p-6 text-sm"><h2 className="text-lg font-semibold">Account requests</h2><p className="mt-2 text-muted-foreground">Registered accounts appear here when you’re signed in as an administrator.</p></section>;
  return <section className={embedded ? "min-w-0 space-y-4 text-sm text-card-foreground" : "min-w-0 space-y-4 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground sm:p-4"} aria-labelledby="account-requests-title">
    <h2 id="account-requests-title" className="sr-only">Account requests</h2>
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Account access filters">
      <div role="search" className="relative min-w-0 w-full sm:w-80">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"/>
        <Input type="search" aria-label="Search accounts" placeholder="Search name or email…" className="pl-9" value={draftSearch} maxLength={254} disabled={!!activating} onChange={event=>setDraftSearch(event.target.value)} />
      </div>
      <div className="w-44"><NativeSelect aria-label="Account access status" value={status} disabled={!!activating} onChange={event=>{setLoading(true);setStatus(event.target.value);}}><option value="pending">Awaiting access</option><option value="inactive">Inactive</option><option value="active">Active</option><option value="all">All accounts</option></NativeSelect></div>
      <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label="Refresh requests" title="Refresh requests" disabled={loading || !!activating} onClick={()=>{void load();void refresh();}}><RefreshCw aria-hidden="true" className={loading ? "motion-safe:animate-spin" : ""} /></Button>
    </div>
    {message && <p className="rounded-lg bg-secondary p-3 text-secondary-foreground" role="status">{message}</p>}
    {error && <p className="text-destructive" role="alert">{error}</p>}
    {loading ? <ContentLoading label="Loading registered accounts…" />
      : !accounts.length && !error ? <div className="py-8 text-center"><UserCheck aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">{status === "pending" && !search ? "No accounts awaiting access" : "No matching accounts"}</h3></div> : null}
    {!loading && accounts.length > 0 && <Table aria-label="Accounts" containerProps={{className:"lg:rounded-xl lg:border"}} className="max-lg:block lg:table-fixed">
      <TableHeader className="max-lg:sr-only"><TableRow>
        <TableHead className="w-[32%] pl-4">Account</TableHead><TableHead>Sign-in method</TableHead>
        <TableHead>Verification</TableHead><TableHead>Status</TableHead><TableHead className="w-28 text-center">Actions</TableHead>
      </TableRow></TableHeader>
      <TableBody className="max-lg:grid max-lg:gap-3">{accounts.map(account =>
        <TableRow key={account.id} className="account-request-card max-lg:flex max-lg:flex-wrap max-lg:items-center max-lg:gap-2 max-lg:rounded-lg max-lg:border max-lg:last:border-b max-lg:p-3 max-lg:[&_td]:p-0">
          <TableCell className="whitespace-normal wrap-anywhere max-lg:w-full lg:py-3 lg:pl-4">
            <strong className="font-medium">{account.name}</strong>
            <p className="text-muted-foreground">{account.email}</p>
            <p className="mt-1 text-xs text-muted-foreground">Registered {new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(account.created_at))}</p>
          </TableCell>
          <TableCell className="whitespace-normal max-lg:w-full max-lg:text-xs">{account.providers.map(provider => provider === "credential" ? "Email and password" : provider === "google" ? "Google" : "Other sign-in").join(" · ") || "No sign-in method"}</TableCell>
          <TableCell className="whitespace-normal"><Badge variant={account.email_verified ? "done" : "hold"}>{account.email_verified ? "Verified" : "Unverified"}</Badge>
            {account.status === "pending" && !account.email_verified && <p className="mt-1 text-xs text-muted-foreground">Email verification is required before approval.</p>}
          </TableCell>
          <TableCell><Badge variant={account.status === "active" ? "done" : account.status === "pending" ? "progress" : "secondary"}>{account.status === "pending" ? "Awaiting access" : account.status === "active" ? "Active" : "Inactive"}</Badge></TableCell>
          <TableCell className="max-lg:ml-auto">{account.status !== "active" && <div className="flex justify-end gap-2 lg:justify-center">
        {account.status === "pending" && <Button variant="outline" size="icon" type="button" title="Reject request" aria-label="Reject request" disabled={!!activating || loading} onClick={() => void reject(account)}>{rejecting && activating===account.id ? <LoaderCircle className="animate-spin" aria-hidden /> : <X aria-hidden />}</Button>}
        <Button variant="default" size="icon" type="button" aria-label={!rejecting && activating === account.id ? "Activating…" : "Activate account"} title={!rejecting && activating === account.id ? "Activating…" : "Activate account"} aria-busy={!rejecting && activating === account.id} disabled={!!activating || loading || (account.status === "pending" && !account.email_verified)} onClick={() => void activate(account)}>
          {!rejecting && activating === account.id ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <UserCheck aria-hidden="true" />}
        </Button>
          </div>}</TableCell>
        </TableRow>
      )}</TableBody>
    </Table>}
    {!loading && cursor && !error && <Button variant="outline" type="button" disabled={!!activating} onClick={() => void load(cursor)}>Load more accounts</Button>}
    {!loading && error && <Button variant="outline" type="button" onClick={() => void load()}>Try again</Button>}
  </section>;
}
