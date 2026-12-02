import { Suspense } from "react";
import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "@/components/access-status";
import { PlatformCompanies } from "@/components/platform-companies";
import "@/app/company.css";
import { pool } from "@/lib/auth-options.mjs";
import { ManagementLoading } from "@/components/management-shell";
export const metadata = {
  title: "Platform administration | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  let allowed = false,
    unavailable = false;
  try {
    allowed = Boolean(
      (
        await pool.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1", [
          user.id,
        ])
      ).rowCount,
    );
  } catch {
    unavailable = true;
  }
  if (unavailable) return <AccessStatus state="unavailable" />;
  if (!allowed)
    return <AccessStatus state="platform-restricted" email={user.email} />;
  return <PlatformCompanies user={{ name: user.name, email: user.email }} />;
}
export default function Page() {
  return (
    <Suspense fallback={<ManagementLoading mode="platform" />}>
      <Content />
    </Suspense>
  );
}
