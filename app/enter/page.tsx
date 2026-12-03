import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { listCompanies } from "@/lib/company-store.mjs";
import { selectedCompany } from "@/lib/company-selection";
import { companyLanding } from "@/lib/role-navigation.mjs";
import { AccessStatus } from "@/components/access-status";
import { PageLoading } from "@/components/loading-state";

async function Entry({
  searchParams,
}: {
  searchParams: Promise<{ context?: string }>;
}) {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  const { context } = await searchParams;
  let destination = "/companies";
  try {
    const data = await listCompanies(pool, user.id);
    if (data.platformAdmin && context !== "company") destination = "/platform";
    else {
      const id = await selectedCompany(user.id);
      destination = companyLanding(
        data.items.find((item: { id: string }) => item.id === id)?.role,
      );
    }
  } catch {
    // The company chooser supplies onboarding and selection without assuming access.
    destination = "/companies?switch=1";
  }
  redirect(destination);
}
export default function Page(props: {
  searchParams: Promise<{ context?: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Entry {...props} />
    </Suspense>
  );
}
