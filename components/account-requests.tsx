"use client";
import { ContentLoading } from "./loading-state";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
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
    mutationBusy.current = true;
    setActivating(account.id); setError(""); setMessage("");
    try {
      await companyRequest("/reject","POST",{userId:account.id});
      setMessage("Access request rejected.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to reject this request.");
    } finally { mutationBusy.current = false; setActivating(null); }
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

  function searchAccounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (search !== draftSearch.trim()) { setLoading(true); setSearch(draftSearch.trim()); }
  }

  if (!remote) return <section className="rounded-xl border border-border bg-card p-6 text-sm"><h2 className="text-lg font-semibold">Account requests</h2><p className="mt-2 text-muted-foreground">Registered accounts appear here when you’re signed in as an administrator.</p></section>;
  return <section className={embedded ? "min-w-0 space-y-4 text-sm text-card-foreground" : "min-w-0 space-y-4 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground sm:p-4"} aria-labelledby="account-requests-title">
    <h2 id="account-requests-title" className="sr-only">Account requests</h2>
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Account access filters">
      <form onSubmit={searchAccounts} role="search" aria-label="Search registered accounts" className="flex min-w-0 w-full gap-2 sm:w-auto">
        <Input aria-label="Search accounts" placeholder="Search name or email…" className="min-w-0 sm:w-64" value={draftSearch} maxLength={254} disabled={!!activating} onChange={event=>setDraftSearch(event.target.value)} />
        <Button type="submit" variant="outline" className="h-10" disabled={!!activating}><Search aria-hidden="true" />Search</Button>
      </form>
      <div className="w-44"><NativeSelect aria-label="Account access status" value={status} disabled={!!activating} onChange={event=>{setLoading(true);setStatus(event.target.value);}}><option value="pending">Awaiting access</option><option value="inactive">Inactive</option><option value="active">Active</option><option value="all">All accounts</option></NativeSelect></div>
      <Button type="button" variant="ghost" size="icon" className="ml-auto" aria-label="Refresh requests" title="Refresh requests" disabled={loading || !!activating} onClick={()=>void load()}><RefreshCw aria-hidden="true" className={loading ? "motion-safe:animate-spin" : ""} /></Button>
    </div>
    {message && <p className="rounded-lg bg-secondary p-3 text-secondary-foreground" role="status">{message}</p>}
    {error && <p className="text-destructive" role="alert">{error}</p>}
    {loading ? <ContentLoading label="Loading registered accounts…" />
      : !accounts.length && !error ? <div className="py-8 text-center"><UserCheck aria-hidden="true" className="mx-auto mb-3 size-6 text-muted-foreground" /><h3 className="font-medium">{status === "pending" ? "No accounts awaiting access" : "No matching accounts"}</h3></div> : null}
    {!loading && accounts.length > 0 && <div className="grid gap-3">{accounts.map(account => <article className="account-request-card grid min-w-0 gap-4 rounded-lg border border-border p-4 sm:grid-cols-[minmax(0,1fr)_auto]" key={account.id}>
      <div className="min-w-0 space-y-2 wrap-anywhere"><h3 className="font-medium">{account.name}</h3><p>{account.email}</p><p className="text-xs leading-relaxed text-muted-foreground">Registered {new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(account.created_at))}</p></div>
      <div className="flex flex-col items-start gap-2 text-xs text-muted-foreground">
        <Badge variant="outline">{account.status === "pending" ? "Awaiting access" : account.status === "active" ? "Active" : "Inactive"}</Badge>
        <span>{account.email_verified ? "Email verified" : "Email not verified"}</span>
        <span>{account.providers.map(provider => provider === "credential" ? "Email and password" : provider === "google" ? "Google" : "Other sign-in").join(" · ") || "No sign-in method"}</span>
        {account.status === "pending" && !account.email_verified && <span>Email verification is required before approval.</span>}
      </div>
      {account.status !== "active" && <div className="flex justify-end gap-2 border-t border-border pt-3 sm:col-span-2">
        {account.status === "pending" && <Button variant="outline" size="icon" type="button" title="Reject request" aria-label="Reject request" disabled={!!activating || loading} onClick={() => void reject(account)}><X aria-hidden /></Button>}
        <Button variant="default" size="icon" type="button" aria-label={activating === account.id ? "Activating…" : "Activate account"} title={activating === account.id ? "Activating…" : "Activate account"} aria-busy={activating === account.id} disabled={!!activating || loading || (account.status === "pending" && !account.email_verified)} onClick={() => void activate(account)}>
          {activating === account.id ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <UserCheck aria-hidden="true" />}
        </Button>
      </div>}
    </article>)}</div>}
    {!loading && cursor && !error && <Button variant="outline" type="button" disabled={!!activating} onClick={() => void load(cursor)}>Load more accounts</Button>}
    {!loading && error && <Button variant="outline" type="button" onClick={() => void load()}>Try again</Button>}
  </section>;
}
