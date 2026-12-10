"use client";
import { LoadingIndicator } from "./loading-state";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Building2,
  MoreHorizontal,
  Pause,
  Plus,
  Play,
  RefreshCw,
  Search,
} from "lucide-react";
import { companyRequest, CompanyRequestError } from "@/lib/company-client";
import { CreateCompanyDialog } from "./create-company-dialog";
import { AppDialog } from "./app-dialog";
import { FormDialogFooter } from "./form-dialog";
import { Button } from "./ui/button";
import { ManagementShell, type ManagementUser } from "./management-shell";

type Company = {
  id: string;
  name: string;
  slug: string;
  suspended: boolean;
  version: number;
};
type Page = { items: Company[]; nextCursor: string | null };
export function PlatformCompanies({
  user,
  initialPage,
}: {
  user: ManagementUser;
  initialPage: Page;
}) {
  const [page, setPage] = useState<Page>(initialPage);
  const [search, setSearch] = useState(""),
    [draft, setDraft] = useState(""),
    [status, setStatus] = useState("all");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<Company | null>(null);
  const generation = useRef(0);
  const skipInitialLoad = useRef(true);
  const load = useCallback(
    async (cursor?: string) => {
      const current = ++generation.current;
      const params = new URLSearchParams({
        search,
        status,
        ...(cursor ? { cursor } : {}),
      });
      try {
        const next = await companyRequest<Page>(
          "/platform?" + params.toString(),
        );
        if (generation.current === current) {
          setPage((previous) => ({
            ...next,
            items: cursor ? [...previous.items, ...next.items] : next.items,
          }));
          setError("");
        }
      } catch (cause) {
        if (generation.current === current)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load companies.",
          );
      } finally {
        if (generation.current === current) setLoading(false);
      }
    },
    [search, status],
  );
  useEffect(() => {
    if (skipInitialLoad.current) {
      skipInitialLoad.current = false;
      return;
    }
    const tracker = generation,
      current = ++tracker.current;
    const params = new URLSearchParams({ search, status });
    companyRequest<Page>("/platform?" + params.toString())
      .then((next) => {
        if (tracker.current === current) {
          setPage(next);
          setError("");
        }
      })
      .catch((cause) => {
        if (tracker.current === current)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load companies.",
          );
      })
      .finally(() => {
        if (tracker.current === current) setLoading(false);
      });
    return () => {
      tracker.current++;
    };
  }, [search, status]);
  async function update() {
    if (!confirm || busy) return;
    const company = confirm;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await companyRequest(
        "/platform/" + encodeURIComponent(company.id),
        "PATCH",
        { suspended: !company.suspended, version: company.version },
      );
      setConfirm(null);
      setNotice(
        company.name + (company.suspended ? " reactivated." : " paused."),
      );
      setLoading(true);
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update company.",
      );
      if (cause instanceof CompanyRequestError && cause.status === 409) {
        setConfirm(null);
        setLoading(true);
        await load();
        setError(
          "Company details changed. Review the refreshed list before trying again.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.trim() !== search) {
      setLoading(true);
      setSearch(draft.trim());
    }
  }
  return (
    <ManagementShell mode="platform" platformAdmin user={user}>
      <div className="management-heading">
        <h1>Companies</h1>
        <div className="management-heading-actions">
          <button
            type="button"
            className="primary-button"
            disabled={busy}
            onClick={() => {
              setError("");
              setCreating(true);
            }}
          >
            <Plus size={16} />
            Create company
          </button>
          <button
            type="button"
            className="management-icon-button"
            aria-label="Refresh companies"
            title="Refresh"
            disabled={loading || busy}
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </div>
      {error && !confirm && (
        <p role="alert" className="management-notice error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="management-notice">
          {notice}
        </p>
      )}
      <section className="management-panel" aria-label="Company directory">
        <div className="management-toolbar">
          <form
            className="management-search"
            role="search"
            onSubmit={submitSearch}
          >
            <label>
              <Search size={17} />
              <input
                type="search"
                aria-label="Search companies"
                placeholder="Search companies…"
                value={draft}
                maxLength={120}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <button type="submit" className="secondary-button" disabled={busy}>
              Search
            </button>
          </form>
          <select
            aria-label="Company status"
            value={status}
            disabled={busy}
            onChange={(event) => {
              setLoading(true);
              setStatus(event.target.value);
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
          </select>
        </div>
        {loading && (
          <div className="management-list-loading"><LoadingIndicator label="Loading companies…" /></div>
        )}
        {page.items.length > 0 && (
          <table
            className="platform-table"
            aria-label="Companies"
            aria-busy={loading || busy}
          >
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((company) => (
                <tr key={company.id}>
                  <td>
                    <Link
                      href={
                        "/platform/companies/" + encodeURIComponent(company.id)
                      }
                      className="platform-company-name"
                    >
                      {company.name}
                    </Link>
                    <span className="platform-company-address">
                      {company.slug}
                    </span>
                  </td>
                  <td>
                    <span
                      className={
                        "management-status " +
                        (company.suspended ? "paused" : "active")
                      }
                    >
                      {company.suspended ? "Paused" : "Active"}
                    </span>
                  </td>
                  <td>
                    <details
                      className="management-row-menu"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.currentTarget.removeAttribute("open");
                          event.currentTarget.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      <summary
                        className="management-icon-button"
                        aria-label={"Actions for " + company.name}
                      >
                        <MoreHorizontal size={18} />
                      </summary>
                      <div>
                        <button
                          type="button"
                          disabled={busy || loading}
                          onClick={(event) => {
                            const menu = event.currentTarget.closest("details");
                            menu?.removeAttribute("open");
                            menu?.querySelector("summary")?.focus();
                            setError("");
                            setConfirm(company);
                          }}
                        >
                          {company.suspended ? (
                            <Play size={15} />
                          ) : (
                            <Pause size={15} />
                          )}
                          {company.suspended
                            ? "Reactivate company"
                            : "Pause company"}
                        </button>
                      </div>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!loading && !page.items.length && (
          <div className="management-empty">
            <Building2 size={28} />
            <h2>
              {search || status !== "all"
                ? "No matching companies"
                : error
                  ? "Companies unavailable"
                  : "No companies yet"}
            </h2>
            <p>
              {search || status !== "all"
                ? "Try another search or status."
                : error
                  ? "Refresh to try again."
                  : "Companies will appear here when they’re created."}
            </p>
          </div>
        )}
        {page.nextCursor && (
          <div className="management-pagination">
            <button
              className="secondary-button"
              type="button"
              disabled={loading || busy}
              onClick={() => {
                setLoading(true);
                void load(page.nextCursor!);
              }}
            >
              Load more companies
            </button>
          </div>
        )}
      </section>
      {creating && (
        <CreateCompanyDialog
          onClose={() => setCreating(false)}
          onCreated={(company) => {
            setCreating(false);
            setNotice(
              `${company.name} created. ${company.adminAccountCreated ? "The Company Admin account uses the configured default password." : "The existing account keeps its password."}`,
            );
            setLoading(true);
            void load();
          }}
        />
      )}
      {confirm && (
        <AppDialog
          title={confirm.suspended ? "Reactivate company" : "Pause company"}
          busy={busy}
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm.suspended
              ? "Restore access for members of "
              : "Pause access for every member of "}
            <strong>{confirm.name}</strong>?
            {!confirm.suspended && " Company records will be preserved."}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <FormDialogFooter>
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={confirm.suspended ? "default" : "destructive"}
              disabled={busy}
              aria-busy={busy}
              onClick={() => void update()}
            >
              {busy
                ? "Saving…"
                : confirm.suspended
                  ? "Confirm reactivation"
                  : "Confirm pause"}
            </Button>
          </FormDialogFooter>
        </AppDialog>
      )}
    </ManagementShell>
  );
}
