import { Suspense } from "react";
import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { readCompanyJoin } from "@/lib/company-store.mjs";
import { WorkspaceError } from "@/lib/workspace-store.mjs";
import { normalizeCompanyCode } from "@/lib/signup-company";
import { JoinCompany } from "@/components/join-company";
import { AccessStatus } from "@/components/access-status";
import { PageLoading } from "@/components/loading-state";

export const metadata = {
  title: "Join your company | Task Manager",
  robots: { index: false, follow: false },
};
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ company?: string }>;
}) {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  const raw = (await searchParams).company;
  const code = normalizeCompanyCode(raw);
  let company,
    error = "";
  if (!code) error = "Enter the company code provided by your administrator.";
  else {
    try {
      company = await readCompanyJoin(pool, user.id, code);
    } catch (cause) {
      error =
        cause instanceof WorkspaceError
          ? cause.message
          : "Unable to load your company. Please try again.";
    }
  }
  return (
    <JoinCompany
      key={code || "empty"}
      code={code || ""}
      company={company}
      error={error}
    />
  );
}
export default function Page(props: {
  searchParams: Promise<{ company?: string }>;
}) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Content {...props} />
    </Suspense>
  );
}
