import "server-only";
import { authConfigured } from "./auth";
import { requireSession } from "./session";
import { pool } from "./auth-options.mjs";
import { listRecords, WorkspaceError } from "./workspace-store.mjs";
import type { AccessRole } from "./workspace-directory";

export type WorkspaceAccess = {
  mode: "preview" | "authenticated";
  isAdmin: boolean;
  name: string;
  email: string;
  role?: AccessRole;
  userId?: string;
  state?: "ready" | "pending" | "setup" | "unavailable";
  timezone?: string;
};

export async function getWorkspaceAccess(): Promise<WorkspaceAccess> {
  // The unconfigured application only contains explicitly labeled local demo data.
  if (!authConfigured())
    return {
      mode: "preview",
      isAdmin: true,
      name: "Workspace preview",
      email: "",
    };
  const { user } = await requireSession();
  try {
    const workspace = await listRecords(pool, process.env.WORKSPACE_ID || "coliconstruct", user.id, "workspace");
    const role = workspace.viewer.role as AccessRole;
    return { mode: "authenticated", isAdmin: role === "Admin", role, userId: user.id,
      name: user.name, email: user.email, state: "ready", timezone: workspace.timezone };
  } catch (error) {
    const state = error instanceof WorkspaceError && error.status === 403 ? "pending"
      : ["42P01", "42703"].includes((error as { code?: string }).code ?? "") ? "setup" : "unavailable";
    return { mode: "authenticated", isAdmin: false, userId: user.id, name: user.name, email: user.email, state };
  }
}
