import { redirect } from "next/navigation";
import { listCompanies } from "@/lib/company-store.mjs";
import { pool } from "@/lib/auth-options.mjs";
import { Suspense } from "react";
import { connection } from "next/server";
import { Companies } from "@/components/companies";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "@/components/access-status";
import "@/app/company.css";
import { ManagementLoading } from "@/components/management-shell";
export const metadata = {
  title: "Your companies | Task Manager",
  robots: { index: false, follow: false },
};
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ switch?: string }>;
}) {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  const query = await searchParams;
  let data;
  try {
    data = await listCompanies(pool, user.id);
  } catch {
    return <AccessStatus state="unavailable" />;
  }
  if (query.switch !== "1" && data.platformAdmin) redirect("/platform");
  return (
    <Companies
      user={{ name: user.name, email: user.email }}
      initialData={data}
    />
  );
}
export default function Page(props: {
  searchParams: Promise<{ switch?: string }>;
}) {
  return (
    <Suspense fallback={<ManagementLoading mode="companies" />}>
      <Content {...props} />
    </Suspense>
  );
}
