import { Suspense } from "react";
import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "@/components/access-status";
import { PlatformCompanies } from "@/components/platform-companies";
import "@/app/company.css";
export const metadata = {
  title: "Platform administration | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  await requireSession();
  return <PlatformCompanies />;
}
export default function Page() {
  return (
    <Suspense fallback={<p>Checking platform access…</p>}>
      <Content />
    </Suspense>
  );
}
