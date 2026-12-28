import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { pool } from "@/lib/auth-options.mjs";
import { authConfigured } from "@/lib/auth";
import { platformCompanyDetails } from "@/lib/company-store.mjs";
import { WorkspaceError } from "@/lib/workspace-store.mjs";
import {
  ManagementShell,
  ManagementLoading,
} from "@/components/management-shell";
import { AccessStatus } from "@/components/access-status";
import { CompanyCodeSettings } from "@/components/company-code-settings";
import { OpenCompanyButton } from "@/components/open-company-button";
import { PlatformCompanyStatus } from "@/components/platform-company-status";

export const metadata = {
  title: "Company management | Task Manager",
  robots: { index: false, follow: false },
};
async function Content({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  const { id } = await params;
  let company;
  try {
    company = await platformCompanyDetails(pool, user.id, id);
  } catch (error) {
    if (error instanceof WorkspaceError && error.status === 404) notFound();
    return (
      <AccessStatus
        state={
          error instanceof WorkspaceError && error.status === 403
            ? "platform-restricted"
            : "unavailable"
        }
      />
    );
  }
  return (
    <ManagementShell
      title={company.name}
      mode="platform"
      platformAdmin
      user={{ name: user.name, email: user.email }}
    >
      <Link prefetch={false} href="/platform" className={buttonVariants({ variant: "outline" })}>
        Back to companies
      </Link>
      <div className="flex flex-wrap items-center justify-end gap-4">
        <span
          className={
            "rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
          }
        >
          {company.suspended ? "Paused" : "Active"}
        </span>
      </div>
      <section className="space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground [&>h2]:text-lg [&>h2]:font-semibold [&_dl]:grid [&_dl]:gap-3 sm:[&_dl]:grid-cols-[150px_minmax(0,1fr)] [&_dt]:text-muted-foreground [&_dd]:min-w-0 [&_dd]:wrap-anywhere [&_li]:wrap-anywhere [&_li>span]:block [&_dd>span]:block [&_ul]:space-y-3">
        <h2 className="sr-only">Company details</h2>
        <dl>
          <dt>Company code</dt>
          <dd>
            <CompanyCodeSettings company={company} />
          </dd>
          <dt>Company Admin</dt>
          <dd>
            {company.owner_name || "Unassigned"}
            {company.owner_email && <span>{company.owner_email}</span>}
            {company.owner_email && <div className="mt-2 flex flex-wrap gap-2">
              <Badge variant={company.owner_setup_pending || !company.administrators.length ? "hold" : "done"}>
                {!company.administrators.length ? "Inactive" : company.owner_setup_pending ? "Password setup pending" : "Active"}
              </Badge>
              <Badge variant={company.owner_verified ? "done" : "hold"}>{company.owner_verified ? "Email verified" : "Email unverified"}</Badge>
            </div>}
          </dd>
        </dl>
        {!company.administrators.length && (
          <p>No active company administrators.</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {company.can_administer && !company.suspended && (
            <OpenCompanyButton id={company.id} />
          )}
          <PlatformCompanyStatus company={company} />
        </div>
      </section>
    </ManagementShell>
  );
}
export default function Page(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<ManagementLoading mode="platform" />}>
      <Content {...props} />
    </Suspense>
  );
}
