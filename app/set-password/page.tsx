import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { authConfigured } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { requireSession } from "@/lib/session";
import { passwordSetupRequired } from "@/lib/password-setup.mjs";
import { AccessStatus } from "@/components/access-status";
import { PageLoading } from "@/components/loading-state";
import { PasswordSetup } from "@/components/password-setup";

export const metadata = {
  title: "Choose a new password | Task Manager",
  robots: { index: false, follow: false },
};

async function Content() {
  await connection();
  if (!authConfigured()) return <AccessStatus state="unconfigured" />;
  const { user } = await requireSession(true);
  if (!await passwordSetupRequired(pool, user.id)) redirect("/enter");
  return <PasswordSetup />;
}

export default function Page() {
  return <Suspense fallback={<PageLoading />}><Content /></Suspense>;
}
