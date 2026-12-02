import { Suspense } from "react";
import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "@/components/access-status";
import { PlatformCompanies } from "@/components/platform-companies";
import "@/app/company.css";
import { pool } from "@/lib/auth-options.mjs";
import { platformCompanies } from "@/lib/company-store.mjs";
import { WorkspaceError } from "@/lib/workspace-store.mjs";
import { ManagementLoading } from "@/components/management-shell";
export const metadata = {
  title: "Platform administration | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  let initialPage;
  try {
    initialPage = await platformCompanies(pool, user.id);
  } catch (error) {
    return (
      <AccessStatus
        state={
          error instanceof WorkspaceError && error.status === 403
            ? "platform-restricted"
            : "unavailable"
        }
        email={user.email}
      />
    );
  }
  return (
    <PlatformCompanies
      user={{ name: user.name, email: user.email }}
      initialPage={initialPage}
    />
  );
}
export default function Page() {
  return (
    <Suspense fallback={<ManagementLoading mode="platform" />}>
      <Content />
    </Suspense>
  );
}
