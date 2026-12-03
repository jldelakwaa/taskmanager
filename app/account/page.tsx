import { Suspense } from "react";
import { connection } from "next/server";
import { requireSession } from "@/lib/session";
import { authConfigured } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { AccessStatus } from "@/components/access-status";
import {
  ManagementShell,
  ManagementLoading,
} from "@/components/management-shell";
import { PasswordSettings } from "@/components/password-settings";
import { AppearanceSettings } from "@/components/appearance-settings";

export const metadata = {
  title: "Account settings | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  let platformAdmin = false,
    hasPassword = false;
  try {
    const settings = (
      await pool.query(
        `SELECT EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS platform_admin, EXISTS(SELECT 1 FROM "account" WHERE "userId"=$1 AND "providerId"='credential' AND password IS NOT NULL) AS has_password`,
        [user.id],
      )
    ).rows[0];
    platformAdmin = settings.platform_admin;
    hasPassword = settings.has_password;
  } catch {
    return <AccessStatus state="unavailable" />;
  }
  return (
    <ManagementShell
      accountSettings
      mode={platformAdmin ? "platform" : "companies"}
      platformAdmin={platformAdmin}
      user={{ name: user.name, email: user.email }}
    >
      <div className="management-heading">
        <h1>Account settings</h1>
      </div>
      <div className="workspace-page-stack">
        <AppearanceSettings />
        {hasPassword && <PasswordSettings />}
      </div>
    </ManagementShell>
  );
}
export default function Page() {
  return (
    <Suspense fallback={<ManagementLoading mode="companies" />}>
      <Content />
    </Suspense>
  );
}
