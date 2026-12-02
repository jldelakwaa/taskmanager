import "server-only";
import { authConfigured } from "./auth";
import { requireSession } from "./session";
import { currentCompanyContext } from "./company-selection";
import { redirect } from "next/navigation";
import { getWorkspaceAccess } from "./workspace-access";
import { companyLanding } from "./role-navigation.mjs";

// Used by pages as well as navigation: hidden menus are not the access boundary.
export async function guardCompanyPage(adminOnly = false) {
  if (!adminOnly || !authConfigured()) return getWorkspaceAccess();
  const { user } = await requireSession();
  let context;
  try {
    context = await currentCompanyContext(user.id);
  } catch {
    return getWorkspaceAccess();
  }
  if (context.role !== "Admin") redirect(companyLanding(context.role));
  return {
    mode: "authenticated" as const,
    isAdmin: true,
    state: "ready" as const,
    role: context.role as "Admin",
    name: user.name,
    email: user.email,
    userId: user.id,
  };
}
