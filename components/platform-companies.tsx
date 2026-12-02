"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { companyRequest } from "@/lib/company-client";
type Company = {
  id: string;
  name: string;
  slug: string;
  suspended: boolean;
  version: number;
};
type Page = { items: Company[]; nextCursor: string | null };
export function PlatformCompanies() {
  const [page, setPage] = useState<Page>({ items: [], nextCursor: null }),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    companyRequest<Page>("/platform")
      .then((data) => {
        if (active) setPage(data);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function update(company: Company) {
    setBusy(true);
    setError("");
    try {
      await companyRequest(
        `/platform/${encodeURIComponent(company.id)}`,
        "PATCH",
        { suspended: !company.suspended, version: company.version },
      );
      setPage(await companyRequest<Page>("/platform"));
      setConfirm(null);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update company.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="company-page">
      <Link href="/companies">Your companies</Link>
      <h1>Platform administration</h1>
      <p>
        Manage customer service access. Platform access does not grant
        permission to view a company’s tasks or reports.
      </p>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Loading companies…</p>}
      <section className="company-grid">
        {page.items.map((company) => (
          <article className="company-card" key={company.id}>
            <h2>{company.name}</h2>
            <p>
              {company.slug} · {company.suspended ? "Service paused" : "Active"}
            </p>
            {confirm === company.id ? (
              <>
                <p>
                  {company.suspended
                    ? "Reactivate this company’s access?"
                    : "Pause access for every member of this company? Records will be preserved."}
                </p>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => void update(company)}
                >
                  Confirm {company.suspended ? "reactivation" : "pause"}
                </button>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => setConfirm(null)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => setConfirm(company.id)}
              >
                {company.suspended ? "Reactivate company" : "Pause company"}
              </button>
            )}
          </article>
        ))}
      </section>
      {page.nextCursor && (
        <button
          className="secondary-button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const next = await companyRequest<Page>(
                `/platform?cursor=${encodeURIComponent(page.nextCursor!)}`,
              );
              setPage((previous) => ({
                ...next,
                items: [...previous.items, ...next.items],
              }));
            } catch (cause) {
              setError(
                cause instanceof Error
                  ? cause.message
                  : "Unable to load companies.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Load more companies
        </button>
      )}
    </main>
  );
}
