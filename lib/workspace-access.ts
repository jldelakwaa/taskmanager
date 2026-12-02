import "server-only";
import { cache } from "react";
import { authConfigured } from "./auth";
import { requireSession } from "./session";
import { pool } from "./auth-options.mjs";
import { readWorkspaceSnapshot, WorkspaceError } from "./workspace-store.mjs";
import {
  mapWorkspaceSnapshot,
  type WorkspaceSnapshot,
} from "./workspace-client";
import type { AccessRole } from "./workspace-directory";
import { currentCompanyContext } from "./company-selection";

export type WorkspaceAccess = {
  mode: "preview" | "authenticated";
  isAdmin: boolean;
  platformAdmin?: boolean;
  companyCount?: number;
  name: string;
  email: string;
  role?: AccessRole;
  userId?: string;
  state?: "ready" | "pending" | "setup" | "unavailable" | "choose-company";
  timezone?: string;
  initialSnapshot?: WorkspaceSnapshot;
};

export const getWorkspaceAccess = cache(
  async function getWorkspaceAccess(): Promise<WorkspaceAccess> {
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
      const context = await currentCompanyContext(user.id);
      const payload = await readWorkspaceSnapshot(
        pool,
        context.id,
        user.id,
      );
      const initialSnapshot = mapWorkspaceSnapshot(payload);
      const role = initialSnapshot.role as AccessRole;
      return {
        mode: "authenticated",
        isAdmin: role === "Admin",
        platformAdmin: context.platformAdmin,
        companyCount: context.companyCount,
        role,
        userId: user.id,
        name: user.name,
        email: user.email,
        state: "ready",
        timezone: payload.workspace.timezone,
        initialSnapshot,
      };
    } catch (error) {
      if (
        error instanceof WorkspaceError &&
        error.message === "Choose a company to continue."
      )
        return {
          mode: "authenticated",
          isAdmin: false,
          userId: user.id,
          name: user.name,
          email: user.email,
          state: "choose-company",
        };
      const state =
        error instanceof WorkspaceError && error.status === 403
          ? "pending"
          : ["42P01", "42703"].includes((error as { code?: string }).code ?? "")
            ? "setup"
            : "unavailable";
      return {
        mode: "authenticated",
        isAdmin: false,
        userId: user.id,
        name: user.name,
        email: user.email,
        state,
      };
    }
  },
);
