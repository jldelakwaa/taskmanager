"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { companyRequest, openCompany } from "@/lib/company-client";
import { useMarketingTheme } from "./marketing-theme";
import { SignOutButton } from "./sign-out-button";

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
export function Companies() {
  const { theme, setTheme } = useMarketingTheme();
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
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
      setData(await companyRequest<Data>());
      setNotice("Access requested. Your company administrator will review it.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action("", { name: form.get("name"), slug: form.get("slug") }, true);
  }
  return (
    <main className="company-page" data-theme={theme}>
      <header className="company-page-header">
        <Link href="/">Task Manager</Link>
        <div>
          <button
            className="secondary-button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <SignOutButton />
        </div>
      </header>
      <h1>Your companies</h1>
      <p>
        Choose where you want to work. Each company has its own team, projects,
        and records.
      </p>
      {error && (
        <p role="alert" className="workspace-notice">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading your companies…</p>}
      {data && (
        <>
          {!data.emailVerified && (
            <p className="workspace-notice">
              Verify your email before creating a company or requesting access.{" "}
              <Link href="/verify-email">Email verification</Link>. You can also
              sign in with a verified Google account.
            </p>
          )}
          {data.platformAdmin && (
            <p>
              <Link href="/platform">Platform administration</Link>
            </p>
          )}
          <section
            className="company-grid"
            aria-label="Your company memberships"
          >
            {data.items.map((company) => (
              <article className="company-card" key={company.id}>
                <h2>{company.name}</h2>
                <p>
                  {company.slug} · {company.role}
                </p>
                {company.suspended ? (
                  <p>Service is paused for this company. Contact support.</p>
                ) : (
                  <button
                    className="primary-button"
                    disabled={busy}
                    onClick={() =>
                      void action("/select", { id: company.id }, true)
                    }
                  >
                    Open {company.name}
                  </button>
                )}
              </article>
            ))}
          </section>
          {!data.items.length && (
            <p>
              You haven’t joined a company yet. Use an invitation, request
              access below, or create a company.
            </p>
          )}
          {!!data.requests.length && (
            <section>
              <h2>Awaiting company approval</h2>
              <ul>
                {data.requests.map((item) => (
                  <li key={item.slug}>
                    {item.name} ({item.slug})
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="company-grid">
            <section className="company-card">
              <h2>Create a company</h2>
              <p>You’ll become its first administrator and owner.</p>
              <form onSubmit={create}>
                <fieldset disabled={busy || !data.emailVerified}>
                  <label>
                    Company name
                    <input name="name" required maxLength={120} />
                  </label>
                  <label>
                    Company address
                    <input
                      name="slug"
                      required
                      pattern="[a-z0-9][a-z0-9-]{1,61}[a-z0-9]"
                      minLength={3}
                      maxLength={63}
                      placeholder="your-company"
                      autoCapitalize="none"
                    />
                  </label>
                  <p>
                    Use 3–63 lowercase letters, numbers and hyphens. Share this
                    address with people requesting access.
                  </p>
                  <button className="primary-button" type="submit">
                    {busy ? "Please wait…" : "Create company"}
                  </button>
                </fieldset>
              </form>
            </section>
            <section className="company-card">
              <h2>Join an existing company</h2>
              <p>
                Ask its administrator for the company address or an invitation
                link.
              </p>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void action("/join", {
                    slug: new FormData(event.currentTarget).get("slug"),
                  });
                }}
              >
                <fieldset disabled={busy || !data.emailVerified}>
                  <label>
                    Company address
                    <input
                      name="slug"
                      required
                      maxLength={63}
                      placeholder="company-address"
                      autoCapitalize="none"
                    />
                  </label>
                  <button className="secondary-button" type="submit">
                    Request access
                  </button>
                </fieldset>
              </form>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
