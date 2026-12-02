import { Suspense } from "react";
import { connection } from "next/server";
import { Companies } from "@/components/companies";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "@/components/access-status";
import "@/app/company.css";
export const metadata = {
  title: "Your companies | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  await requireSession();
  return <Companies />;
}
export default function Page() {
  return (
    <Suspense fallback={<p>Loading companies…</p>}>
      <Content />
    </Suspense>
  );
}
