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
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  return <Companies user={{ name: user.name, email: user.email }} />;
}
export default function Page() {
  return (
    <Suspense fallback={<ManagementLoading mode="companies" />}>
      <Content />
    </Suspense>
  );
}
