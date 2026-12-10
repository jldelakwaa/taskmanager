"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Building2 } from "lucide-react";
import { companyRequest, openCompany } from "@/lib/company-client";
import { AppDialog } from "./app-dialog";
import { FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ManagementShell, type ManagementUser } from "./management-shell";
import { ContentLoading } from "./loading-state";

type Company = {
  id: string;
  name: string;
  slug: string;
  role: string;
  suspended: boolean;
  version: number;
};
export type CompanyListData = {
  items: Company[];
  requests: { name: string; slug: string }[];
  emailVerified: boolean;
  platformAdmin: boolean;
};
export function Companies({
  user,
  initialData,
}: {
  user: ManagementUser;
  initialData: CompanyListData;
}) {
  const [data, setData] = useState<CompanyListData | null>(initialData),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false),
    [form, setForm] = useState<"join" | null>(null);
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
      setData(await companyRequest<CompanyListData>());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void action("/join", { slug: fields.get("slug") });
  }
  return (
    <ManagementShell
      mode="companies"
      platformAdmin={data?.platformAdmin}
      user={user}
    >
      <div className="flex flex-wrap items-center justify-between gap-4 [&>h1]:min-w-0 [&>h1]:text-2xl [&>h1]:font-semibold [&>h1]:wrap-anywhere">
        <h1>Choose company</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy || !data}
            onClick={() => {
              setError("");
              setForm("join");
            }}
          >
            Join company
          </Button>
        </div>
      </div>
      {error && !form && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm leading-relaxed [&_a]:text-primary [&_a]:underline">
          {notice}
        </p>
      )}
      {!data && !error && (
        <ContentLoading label="Loading companies…" />
      )}
      {data && (
        <>
          {!data.emailVerified && (
            <p className="rounded-lg border border-border bg-card p-4 text-sm leading-relaxed [&_a]:text-primary [&_a]:underline">
              Verify your email before an access request can be approved.{" "}
              <Link href="/verify-email">Verify email</Link>
            </p>
          )}
          <section
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
            aria-label="Your company memberships"
          >
            {data.items.map((company) => (
              <article
                className="management-company-card flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-5 text-card-foreground [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:wrap-anywhere [&_p]:text-sm [&_p]:text-muted-foreground [&_p]:wrap-anywhere [&>header]:flex [&>header]:justify-between [&>footer]:mt-auto [&>footer]:flex [&>footer]:flex-wrap [&>footer]:items-center [&>footer]:justify-between [&>footer]:gap-3"
                key={company.id}
              >
                <header>
                  <span className="grid size-10 place-items-center rounded-lg bg-secondary text-primary">
                    <Building2 size={21} />
                  </span>
                  {company.suspended && (
                    <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Paused</span>
                  )}
                </header>
                <div>
                  <h2>{company.name}</h2>
                  <p>{company.slug}</p>
                </div>
                <footer>
                  <span className="text-xs text-muted-foreground">
                    {company.role === "Admin" ? "Company Admin" : "Member"}
                  </span>
                  {company.suspended ? (
                    <span className="text-xs text-muted-foreground">Access paused</span>
                  ) : (
                    <Button
                      variant="outline"
                      type="button"
                      disabled={busy}
                      aria-label={"Open " + company.name}
                      onClick={() =>
                        void action("/select", { id: company.id }, true)
                      }
                    >
                      Open <ArrowUpRight size={15} />
                    </Button>
                  )}
                </footer>
              </article>
            ))}
          </section>
          {!data.items.length && (
            <section className="space-y-3 rounded-xl border border-border bg-card p-6 text-center text-muted-foreground">
              <Building2 size={30} />
              <h2>No company selected yet</h2>
              <p>
                Join your company using its code or follow an invitation link.
              </p>
            </section>
          )}
          {data.requests.length > 0 && (
            <section
              className="space-y-4 rounded-xl border border-border bg-card p-5 [&_h2]:text-lg [&_h2]:font-semibold [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:justify-between [&_li]:gap-3 [&_li]:py-2"
              aria-label="Pending access requests"
            >
              <h2>Awaiting approval</h2>
              <ul>
                {data.requests.map((item) => (
                  <li key={item.slug}>
                    <span>{item.name}</span>
                    <span className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground">Pending</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {form && (
        <AppDialog
          title="Join company"
          busy={busy}
          onClose={() => {
            setForm(null);
            setError("");
          }}
        >
          <p>Enter the company code provided by its administrator.</p>
          <form onSubmit={submit}>
            <fieldset disabled={busy} className="grid min-w-0 gap-5">
              <FormField label="Company code" description="For example, coliconstruct."><Input
                  name="slug"
                  required
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9](?:[a-z0-9]|-){1,61}[a-z0-9]"
                  placeholder="company-code"
                  autoCapitalize="none"
                  autoFocus
                />
              </FormField>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <FormDialogFooter>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => setForm(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" aria-busy={busy}>
                  {busy ? "Sending…" : "Request access"}
                </Button>
              </FormDialogFooter>
            </fieldset>
          </form>
        </AppDialog>
      )}
    </ManagementShell>
  );
}
