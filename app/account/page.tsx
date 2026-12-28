import Link from "next/link";
import { AccountTabs } from "@/components/account-tabs";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { buttonVariants } from "@/components/ui/button";
import { listCompanies } from "@/lib/company-store.mjs";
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
import { SecuritySettings, type DeviceSession } from "@/components/account-security";
import { ProfileSettings, type BirthdayProfile } from "@/components/birthday-settings";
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
  let memberships: { id: string; name: string; role: string; suspended: boolean }[] = [];
  let requests: { id: string; name: string }[] = [];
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
    const access = await listCompanies(pool, user.id);
    memberships = access.items;
    requests = access.requests;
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
      <AccountTabs
        profile={<section className="space-y-5 rounded-xl border bg-card p-4 text-sm text-card-foreground sm:p-6">
          <div className="flex items-center gap-3 border-b pb-5">
            <Avatar className="size-12"><AvatarFallback className="bg-primary/10 text-base font-semibold text-primary">
              {user.name.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}
            </AvatarFallback></Avatar>
            <div className="min-w-0 flex-1 space-y-1 wrap-anywhere">
              <h2 className="text-lg font-semibold">{user.name}</h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{user.email}</span>
                <Badge variant={user.emailVerified ? "done" : "hold"}>{user.emailVerified ? "Email verified" : "Email unverified"}</Badge>
              </div>
              {!user.emailVerified && (authEmailConfigured()
                ? <Link className="text-primary underline" href="/verify-email">Verify email</Link>
                : <p className="text-muted-foreground">Email verification is currently unavailable.</p>)}
            </div>
          </div>
          <ProfileSettings initial={birthday} name={user.name} />
        </section>}
        security={<SecuritySettings sessions={sessions} current={session.id} google={google} hasPassword={hasPassword} />}
        preferences={<><AppearanceSettings />{company && <NotificationSettings key={company.id} company={company} />}</>}
        companies={(!platformAdmin || memberships.length > 0 || requests.length > 0) && (
          <section className="space-y-4 rounded-xl border bg-card p-4 text-sm text-card-foreground sm:p-6">
            <h2 className="text-lg font-semibold">Companies</h2>
            {!memberships.length && <p className="text-muted-foreground">No active memberships.</p>}
            {memberships.map(item => <div key={item.id} className="flex flex-wrap items-center gap-2 border-t pt-3">
              <strong className="min-w-0 wrap-anywhere">{item.name}</strong>
              <Badge variant="secondary">{item.role === "Admin" ? "Company Admin" : "Member"}</Badge>
              {item.suspended ? <Badge variant="hold">Paused</Badge> : item.id === company?.id && <Badge variant="done">Current</Badge>}
            </div>)}
            {requests.map(item => <div className="flex flex-wrap items-center gap-2 border-t pt-3" key={item.id}>
              <span className="wrap-anywhere">{item.name}</span><Badge variant="hold">Awaiting approval</Badge>
            </div>)}
            <Link href="/companies?switch=1" className={buttonVariants()}>Manage companies</Link>
          </section>
        )}
      />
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
