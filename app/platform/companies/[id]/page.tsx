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
      mode="platform"
      platformAdmin
      user={{ name: user.name, email: user.email }}
    >
      <Link href="/platform" className="secondary-button">
        Back to companies
      </Link>
      <div className="management-heading">
        <h1>{company.name}</h1>
        <span
          className={
            "management-status " + (company.suspended ? "paused" : "active")
          }
        >
          {company.suspended ? "Paused" : "Active"}
        </span>
      </div>
      <section className="management-panel company-detail-panel">
        <h2>Company details</h2>
        <dl>
          <dt>Company code</dt>
          <dd>
            <CompanyCodeSettings company={company} />
          </dd>
          <dt>Owner</dt>
          <dd>
            {company.owner_name || "Unassigned"}
            {company.owner_email && <span>{company.owner_email}</span>}
          </dd>
        </dl>
        <h2>Company administrators</h2>
        <ul>
          {company.administrators.map(
            (admin: { name: string; email: string }) => (
              <li key={admin.email}>
                <strong>{admin.name}</strong>
                <span>{admin.email}</span>
              </li>
            ),
          )}
        </ul>
        {!company.administrators.length && (
          <p>No active company administrators.</p>
        )}
        <div className="company-detail-actions">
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
