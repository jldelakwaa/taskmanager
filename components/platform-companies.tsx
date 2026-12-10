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
  Pause,
  Plus,
  Play,
  RefreshCw,
} from "lucide-react";
import { companyRequest, CompanyRequestError } from "@/lib/company-client";
import { CreateCompanyDialog } from "./create-company-dialog";
import { AppDialog } from "./app-dialog";
import { FormDialogFooter } from "./form-dialog";
import { Input } from "./ui/input";
import { NativeSelect } from "./ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Badge } from "./ui/badge";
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
  const usingInitialFilters = useRef(true);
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
    // Reuse the server-provided list, including development effect replays.
    // Once filters change, every subsequent filter change reads fresh data.
    if (usingInitialFilters.current && search === "" && status === "all") return;
    usingInitialFilters.current = false;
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
      <div className="flex flex-wrap items-center justify-between gap-4 [&>h1]:min-w-0 [&>h1]:text-2xl [&>h1]:font-semibold [&>h1]:wrap-anywhere">
        <h1>Companies</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"

            disabled={busy}
            onClick={() => {
              setError("");
              setCreating(true);
            }}
          >
            <Plus size={16} />
            Create company
          </Button>
          <Button
            type="button"
            variant="ghost" size="icon"
            aria-label="Refresh companies"
            title="Refresh companies"
            disabled={loading || busy}
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            <RefreshCw size={17} />
          </Button>
        </div>
      </div>
      {error && !confirm && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm leading-relaxed [&_a]:text-primary [&_a]:underline">
          {notice}
        </p>
      )}
      <section className="min-w-0 rounded-xl border border-border bg-card text-card-foreground" aria-label="Company directory">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <form
            className="flex min-w-0 flex-1 basis-64 items-center gap-2 [&>label]:min-w-0 [&>label]:flex-1"
            role="search"
            onSubmit={submitSearch}
          >
            <label>
              <Input
                type="search"
                aria-label="Search companies"
                placeholder="Search companies…"
                value={draft}
                maxLength={120}
                onChange={(event) => setDraft(event.target.value)}
              />
            </label>
            <Button type="submit" variant="outline" disabled={busy}>
              Search
            </Button>
          </form>
          <div className="w-full sm:w-40"><NativeSelect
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
          </NativeSelect></div>
        </div>
        {loading && (
          <div className="p-4 text-muted-foreground"><LoadingIndicator label="Loading companies…" /></div>
        )}
        {page.items.length > 0 && (
          <Table
            className="table-fixed" containerProps={{ role: "region", "aria-label": "Companies table", tabIndex: 0 }}
            aria-label="Companies"
            aria-busy={loading || busy}
          >
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="px-4">Company</TableHead>
                <TableHead scope="col" className="w-24 px-4">Status</TableHead>
                <TableHead scope="col" className="w-16 px-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.items.map((company) => (
                <TableRow key={company.id}>
                  <TableCell className="whitespace-normal p-4">
                    <Link prefetch={false}
                      href={
                        "/platform/companies/" + encodeURIComponent(company.id)
                      }
                      className="block font-semibold text-primary wrap-anywhere hover:underline"
                    >
                      {company.name}
                    </Link>
                    <span className="mt-1 block text-xs text-muted-foreground wrap-anywhere">
                      {company.slug}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-normal p-4">
                    <Badge variant="outline">
                      {company.suspended ? "Paused" : "Active"}
                    </Badge>
                  </TableCell>
                  <TableCell className="sticky right-0 w-16 bg-card p-3">
                    <Button variant="ghost" size="icon" type="button" disabled={busy || loading} aria-label={company.suspended ? "Reactivate company" : "Pause company"} title={company.suspended ? "Reactivate company" : "Pause company"} onClick={() => { setError(""); setConfirm(company); }}>
                      {company.suspended ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!loading && !page.items.length && (
          <div className="space-y-2 p-6 text-center text-muted-foreground [&>svg]:mx-auto [&>h2]:text-lg [&>h2]:font-semibold [&>h2]:text-foreground">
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
          <div className="flex justify-center border-t border-border p-4">
            <Button
              variant="outline"
              type="button"
              disabled={loading || busy}
              onClick={() => {
                setLoading(true);
                void load(page.nextCursor!);
              }}
            >
              Load more companies
            </Button>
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
