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
      <div className="management-heading">
        <h1>Choose company</h1>
        <div className="management-heading-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={busy || !data}
            onClick={() => {
              setError("");
              setForm("join");
            }}
          >
            Join company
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
        <ContentLoading label="Loading companies…" />
      )}
      {data && (
        <>
          {!data.emailVerified && (
            <p className="management-notice">
              Verify your email before an access request can be approved.{" "}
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
                  <span className="management-role">
                    {company.role === "Admin" ? "Company Admin" : "Member"}
                  </span>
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
                Join your company using its code or follow an invitation link.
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
