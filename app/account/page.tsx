import Link from "next/link";
import { authEmailConfigured } from "@/lib/auth-email.mjs";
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
import { ProfileName, SecuritySettings, type DeviceSession } from "@/components/account-security";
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
  const { user, session } = await requireSession();
  let sessions: DeviceSession[] = [];
  let google = false;
  let companyRole = "";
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
          EXISTS(SELECT 1 FROM "account" WHERE "userId"=$1 AND "providerId"='google') AS google,
          (SELECT json_agg(json_build_object('id',id,'agent',"userAgent",'created',"createdAt") ORDER BY "createdAt" DESC)
            FROM "session" WHERE "userId"=$1 AND "expiresAt">now()) AS sessions,
          (SELECT json_build_object('id',w.id,'name',w.name,'timezone',w.timezone,
            'enabled',COALESCE(p.enabled,true),'due_reminders',COALESCE(p.due_reminders,false))
           FROM tm_workspace w LEFT JOIN tm_notification_preference p
             ON p.workspace_id=w.id AND p.user_id=$1 WHERE w.id=$2) AS company`,
        [user.id, context?.id ?? null],
      )
    ).rows[0];
    companyRole = context?.role === "Admin" ? "Company Admin" : "Member";
    sessions = settings.sessions || [];
    google = settings.google;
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
          <ProfileName initial={user.name} />
          <p className="text-sm text-muted-foreground wrap-anywhere">{user.email}</p>
          {user.emailVerified && <p className="text-sm text-muted-foreground">Email verified</p>}
          {!user.emailVerified && (
            <p className="text-sm text-muted-foreground">
              Email not verified. {authEmailConfigured()
                ? <Link className="text-primary underline" href="/verify-email">Verify email</Link>
                : "Email verification is currently unavailable."}
            </p>
          )}
        </section>
        <BirthdaySettings initial={birthday} />
        <AppearanceSettings />
        <SecuritySettings sessions={sessions} current={session.id} google={google} />
        {hasPassword && <PasswordSettings />}
        {!platformAdmin && <section className="space-y-2 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Companies</h2>
          {company && <p className="text-sm wrap-anywhere">{company.name} · {companyRole}</p>}
          <Link href="/companies?switch=1" className="text-sm text-primary underline">Manage companies and requests</Link>
        </section>}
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
