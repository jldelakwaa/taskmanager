import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionCookie } from "better-auth/cookies";
import { getAuth } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { passwordSetupRequired } from "@/lib/password-setup.mjs";

// Call inside every protected page, server action, or data access function.
export const requireSession = cache(async function requireSession(allowPasswordSetup = false) {
  const requestHeaders = await headers();
  if (!getSessionCookie(requestHeaders)) redirect("/sign-in");
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) redirect("/sign-in");
  if (!allowPasswordSetup && await passwordSetupRequired(pool, session.user.id))
    redirect("/set-password");
  return session;
});
