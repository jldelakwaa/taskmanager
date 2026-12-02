"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight, Building2, Plus } from "lucide-react";
import { companyRequest, openCompany } from "@/lib/company-client";
import { AppDialog } from "./app-dialog";
import { ManagementShell, type ManagementUser } from "./management-shell";

type Company = {
  id: string;
  name: string;
  slug: string;
  role: string;
  suspended: boolean;
  version: number;
};
type Data = {
  items: Company[];
  requests: { name: string; slug: string }[];
  emailVerified: boolean;
  platformAdmin: boolean;
};
export function Companies({ user }: { user: ManagementUser }) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false),
    [form, setForm] = useState<"create" | "join" | null>(null);
  useEffect(() => {
    let active = true;
    companyRequest<Data>()
      .then((value) => {
        if (active) setData(value);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, []);
  async function action(path: string, body: unknown, open = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await companyRequest(path, "POST", body);
      if (open) {
        openCompany();
        return;
      }
      setForm(null);
      setNotice("Access requested. Your company administrator will review it.");
      setData(await companyRequest<Data>());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void action(
      form === "create" ? "" : "/join",
      form === "create"
        ? { name: fields.get("name"), slug: fields.get("slug") }
        : { slug: fields.get("slug") },
      form === "create",
    );
  }
  return (
    <ManagementShell
      mode="companies"
      platformAdmin={data?.platformAdmin}
      user={user}
    >
      <div className="management-heading">
        <h1>My companies</h1>
        <div className="management-heading-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy || !data?.emailVerified}
            onClick={() => {
              setError("");
              setForm("join");
            }}
          >
            Join company
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={busy || !data?.emailVerified}
            onClick={() => {
              setError("");
              setForm("create");
            }}
          >
            <Plus size={16} />
            Create company
          </button>
        </div>
      </div>
      {error && !form && (
        <p role="alert" className="management-notice error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="management-notice">
          {notice}
        </p>
      )}
      {!data && !error && (
        <div
          className="management-loading"
          role="status"
          aria-label="Loading companies"
        >
          <div />
          <div />
        </div>
      )}
      {data && (
        <>
          {!data.emailVerified && (
            <p className="management-notice">
              Verify your email to create or join a company.{" "}
              <Link href="/verify-email">Verify email</Link>
            </p>
          )}
          <section
            className="management-company-grid"
            aria-label="Your company memberships"
          >
            {data.items.map((company) => (
              <article
                className="management-company-card management-panel"
                key={company.id}
              >
                <header>
                  <span className="management-company-icon">
                    <Building2 size={21} />
                  </span>
                  {company.suspended && (
                    <span className="management-status paused">Paused</span>
                  )}
                </header>
                <div>
                  <h2>{company.name}</h2>
                  <p>{company.slug}</p>
                </div>
                <footer>
                  <span className="management-role">{company.role}</span>
                  {company.suspended ? (
                    <span className="management-role">Access paused</span>
                  ) : (
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={busy}
                      aria-label={"Open " + company.name}
                      onClick={() =>
                        void action("/select", { id: company.id }, true)
                      }
                    >
                      Open <ArrowUpRight size={15} />
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </section>
          {!data.items.length && (
            <section className="management-panel management-empty">
              <Building2 size={30} />
              <h2>No company selected yet</h2>
              <p>
                Create a company, join an existing one, or follow an invitation
                link.
              </p>
            </section>
          )}
          {data.requests.length > 0 && (
            <section
              className="management-panel management-requests"
              aria-label="Pending access requests"
            >
              <h2>Awaiting approval</h2>
              <ul>
                {data.requests.map((item) => (
                  <li key={item.slug}>
                    <span>{item.name}</span>
                    <span className="management-status">Pending</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {form && (
        <AppDialog
          title={form === "create" ? "Create company" : "Join company"}
          busy={busy}
          onClose={() => {
            setForm(null);
            setError("");
          }}
        >
          <p>
            {form === "create"
              ? "You’ll become the company’s owner and first administrator."
              : "Enter the company address provided by its administrator."}
          </p>
          <form onSubmit={submit}>
            <fieldset disabled={busy || !data?.emailVerified}>
              {form === "create" && (
                <label>
                  Company name
                  <input name="name" required maxLength={120} autoFocus />
                </label>
              )}
              <label>
                Company address
                <input
                  name="slug"
                  required
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]"
                  placeholder={
                    form === "create" ? "your-company" : "company-address"
                  }
                  autoCapitalize="none"
                  autoFocus={form === "join"}
                />
                <small>
                  {form === "create"
                    ? "3–63 lowercase letters, numbers or hyphens."
                    : "For example, coliconstruct."}
                </small>
              </label>
              {error && (
                <p role="alert" className="management-notice error">
                  {error}
                </p>
              )}
              <footer>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setForm(null)}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  {busy
                    ? form === "create"
                      ? "Creating…"
                      : "Sending…"
                    : form === "create"
                      ? "Create company"
                      : "Request access"}
                </button>
              </footer>
            </fieldset>
          </form>
        </AppDialog>
      )}
    </ManagementShell>
  );
}
