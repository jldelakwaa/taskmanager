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
import { currentCompanyContext } from "@/lib/company-selection";
import { WorkspaceError } from "@/lib/workspace-errors.mjs";
import { NotificationSettings, type CompanyPreferences } from "@/components/notification-settings";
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
  let company: CompanyPreferences | undefined;
  let platformAdmin = false,
    hasPassword = false;
  try {
    const context = await currentCompanyContext(user.id).catch((error: unknown) => {
      // Personal settings are available before joining or selecting a company.
      if (error instanceof WorkspaceError && error.status === 403) return null;
      throw error;
    });
    const settings = (
      await pool.query(
        `SELECT (SELECT row_to_json(p) FROM tm_user_profile p WHERE p.user_id=$1) AS birthday, EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS platform_admin, EXISTS(SELECT 1 FROM "account" WHERE "userId"=$1 AND "providerId"='credential' AND password IS NOT NULL) AS has_password,
          (SELECT json_build_object('id',w.id,'name',w.name,'timezone',w.timezone,
            'enabled',COALESCE(p.enabled,true),'due_reminders',COALESCE(p.due_reminders,false))
           FROM tm_workspace w LEFT JOIN tm_notification_preference p
             ON p.workspace_id=w.id AND p.user_id=$1 WHERE w.id=$2) AS company`,
        [user.id, context?.id ?? null],
      )
    ).rows[0];
    company = settings.company;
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
        <section className="space-y-1 rounded-xl border border-border bg-card p-5 text-card-foreground">
          <h2 className="font-semibold">Profile</h2>
          <p className="text-sm wrap-anywhere">{user.name}</p>
          <p className="text-sm text-muted-foreground wrap-anywhere">{user.email}</p>
        </section>
        <BirthdaySettings initial={birthday} />
        <AppearanceSettings />
        {hasPassword && <PasswordSettings />}
        {company && <NotificationSettings key={company.id} company={company} />}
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
