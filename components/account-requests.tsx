"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, RefreshCw, Search, UserCheck } from "lucide-react";
import { workspaceRequest, WorkspaceRequestError } from "@/lib/workspace-client";
import type { AccessRole } from "@/lib/workspace-directory";
import { useWorkspaceData } from "./workspace-data";

type Account = {
  id: string; name: string; email: string; email_verified: boolean; created_at: string;
  role: AccessRole | null; version: number | null; status: "pending" | "active" | "inactive"; providers: string[];
};
type AccountPage = { items: Account[]; nextCursor: string | null };

export function AccountRequests() {
  const { remote, refresh, directory } = useWorkspaceData();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [status, setStatus] = useState("pending");
  const [search, setSearch] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [roles, setRoles] = useState<Record<string, AccessRole>>({});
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

  async function activate(account: Account) {
    if (mutationBusy.current || loading) return;
    mutationBusy.current = true;
    setActivating(account.id); setError(""); setMessage("");
    try {
      const role = roles[account.id] || account.role || "Member";
      await workspaceRequest(`/members/${encodeURIComponent(account.id)}`, "PUT", {
        role, active: true, ...(account.version === null ? {} : { version: account.version }),
      });
      setAccounts(previous => previous.filter(item => item.id !== account.id));
      setMessage(`${account.name} now has team access as ${role === "Admin" ? "an administrator" : role === "Manager" ? "a manager" : "a member"}.`);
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

  if (!remote) return <section className="workspace-panel workspace-empty"><h2>Account requests</h2><p>Registered accounts appear here when you’re signed in as an administrator.</p></section>;
  return <section className="workspace-panel account-requests" aria-labelledby="account-requests-title">
    <div className="workspace-section-toolbar">
      <div><h2 id="account-requests-title">Account requests</h2><p>Review requests to join this company and choose a company role.</p></div>
      <button type="button" className="secondary-button" disabled={loading || !!activating} onClick={() => void load()}><RefreshCw size={15} />Refresh requests</button>
    </div>
    <div className="account-request-filters">
      <form onSubmit={searchAccounts} role="search" aria-label="Search registered accounts">
        <input aria-label="Search accounts" placeholder="Search name or email…" value={draftSearch} maxLength={254} disabled={!!activating} onChange={event => setDraftSearch(event.target.value)} />
        <button type="submit" className="secondary-button" disabled={!!activating}><Search size={15} />Search</button>
      </form>
      <select aria-label="Account access status" value={status} disabled={!!activating} onChange={event => { setLoading(true); setStatus(event.target.value); }}>
        <option value="pending">Awaiting access</option><option value="inactive">Inactive</option><option value="active">Active</option><option value="all">All accounts</option>
      </select>
    </div>
    {message && <p className="workspace-success" role="status">{message}</p>}
    {error && <p className="workspace-notice" role="alert">{error}</p>}
    {loading ? <p className="account-request-loading" role="status"><LoaderCircle size={18} className="animate-spin" />Loading registered accounts…</p>
      : !accounts.length && !error ? <div className="workspace-empty"><UserCheck size={26} /><h3>{status === "pending" ? "No accounts awaiting access" : "No matching accounts"}</h3><p>Only requests and memberships for your company appear here. Refresh to check for new requests.</p></div> : null}
    {!loading && accounts.length > 0 && <div className="account-request-list">{accounts.map(account => <article className="account-request-card" key={account.id}>
      <div className="account-request-person"><h3>{account.name}</h3><p>{account.email}</p><span>Registered {new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(account.created_at))}</span></div>
      <div className="account-request-details">
        <span className={`member-state ${account.status === "active" ? "active" : "inactive"}`}>{account.status === "pending" ? "Awaiting access" : account.status === "active" ? "Active" : "Inactive"}</span>
        <span>{account.email_verified ? "Email verified" : "Email not verified"}</span>
        <span>{account.providers.map(provider => provider === "credential" ? "Email and password" : provider === "google" ? "Google" : "Other sign-in").join(" · ") || "No sign-in method"}</span>
      </div>
      <div className="account-request-actions">
        {account.status === "active" ? <span className="workspace-inline-note">Role: {account.role}. Manage access in Users &amp; roles.</span> : <>
          <label>Team role<select aria-label={`Role for ${account.email}`} disabled={!!activating || loading} value={roles[account.id] || account.role || "Member"} onChange={event => setRoles(previous => ({ ...previous, [account.id]: event.target.value as AccessRole }))}>
            <option value="Member">Member</option><option value="Manager">Manager</option><option value="Admin">Admin</option>
          </select></label>
          <button className="primary-button" type="button" disabled={!!activating || loading || (account.status==="pending"&&!account.email_verified)} title={account.status==="pending"&&!account.email_verified?"Email verification is required before approval.":undefined} onClick={() => void activate(account)}>
            {activating === account.id ? <LoaderCircle className="animate-spin" size={16} /> : <UserCheck size={16} />}{activating === account.id ? "Activating…" : "Activate account"}
          </button>
        </>}
      </div>
    </article>)}</div>}
    {!loading && cursor && !error && <button className="secondary-button" type="button" disabled={!!activating} onClick={() => void load(cursor)}>Load more accounts</button>}
    {!loading && error && <button className="secondary-button" type="button" onClick={() => void load()}>Try again</button>}
  </section>;
}
