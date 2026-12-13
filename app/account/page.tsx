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
import { BirthdaySettings, type BirthdayProfile } from "@/components/birthday-settings";
import { AppearanceSettings } from "@/components/appearance-settings";

export const metadata = {
  title: "Account settings | Task Manager",
  robots: { index: false, follow: false },
};
async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession();
  let birthday: BirthdayProfile = { birthday_month: null, birthday_day: null, share_birthday: true, version: 0 };
  let platformAdmin = false,
    hasPassword = false;
  try {
    const settings = (
      await pool.query(
        `SELECT (SELECT row_to_json(p) FROM tm_user_profile p WHERE p.user_id=$1) AS birthday, EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS platform_admin, EXISTS(SELECT 1 FROM "account" WHERE "userId"=$1 AND "providerId"='credential' AND password IS NOT NULL) AS has_password`,
        [user.id],
      )
    ).rows[0];
    birthday = settings.birthday || birthday;
    platformAdmin = settings.platform_admin;
    hasPassword = settings.has_password;
  } catch {
    return <AccessStatus state="unavailable" />;
  }
  return (
    <ManagementShell
      title="Account settings"
      accountSettings
      mode={platformAdmin ? "platform" : "companies"}
      platformAdmin={platformAdmin}
      user={{ name: user.name, email: user.email }}
    >
      <div className="space-y-5">
        <BirthdaySettings initial={birthday} />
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
