import { Suspense } from "react";
import { connection } from "next/server";
import { authEmailConfigured } from "@/lib/auth-email.mjs";
import { AuthForm } from "./auth-form";
import { AccountRecovery } from "./account-recovery";
import { PageLoading } from "./loading-state";

type Props = { mode: "sign-in" | "sign-up" | "request" | "verify" };

async function ConfiguredForm({ mode }: Props) {
  // Provider settings must match the running auth handler, even after a build is promoted.
  await connection();
  const emailEnabled = authEmailConfigured();
  if (mode === "request" || mode === "verify")
    return <AccountRecovery key={mode} mode={mode} emailEnabled={emailEnabled} />;
  return (
    <AuthForm
      key={mode}
      mode={mode}
      emailEnabled={emailEnabled}
      googleEnabled={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)}
    />
  );
}

export function AuthPage(props: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ConfiguredForm {...props} />
    </Suspense>
  );
}
