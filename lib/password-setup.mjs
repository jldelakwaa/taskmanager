import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { verifyPassword } from "better-auth/crypto";

export async function passwordSetupRequired(pool, userId) {
  return (await pool.query("SELECT 1 FROM tm_password_setup WHERE user_id=$1", [userId])).rowCount > 0;
}

export function passwordSetupHooks(pool) {
  return {
    before: createAuthMiddleware(async ctx => {
      if (ctx.path.startsWith("/passkey/") || ctx.path === "/update-user") {
        const session = await getSessionFromCtx(ctx);
        if (session && await passwordSetupRequired(pool, session.user.id))
          throw new APIError("FORBIDDEN", { message: "Change your temporary password first." });
        if (ctx.path === "/update-user" && ctx.body?.name !== undefined) {
          const name = ctx.body.name;
          if (typeof name !== "string" || !name.trim() || name.trim().length > 80)
            throw new APIError("BAD_REQUEST", { message: "Enter a name of up to 80 characters." });
          return { context: { body: { ...ctx.body, name: name.trim() } } };
        }
        return;
      }
      if (ctx.path !== "/change-password") return;
      const session = await getSessionFromCtx(ctx);
      if (!session) return; // Better Auth enforces authentication and freshness.
      const setup = (await pool.query("SELECT initial_password_hash FROM tm_password_setup WHERE user_id=$1", [session.user.id])).rows[0];
      if (!setup) return;
      const next = ctx.body?.newPassword;
      if (typeof next !== "string" || next.length < 12 || next.length > 128) return;
      if (next === ctx.body?.currentPassword || await verifyPassword({ hash: setup.initial_password_hash, password: next }))
        throw new APIError("BAD_REQUEST", { code: "TEMPORARY_PASSWORD_REUSED", message: "Choose a password different from your temporary and current passwords." });
      // Preserve Better Auth's password validation, current-password check,
      // password hashing, session replacement, cookies and rate limiting.
      return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
    }),
    after: createAuthMiddleware(async ctx => {
      if (ctx.path !== "/change-password") return;
      const result = ctx.context.returned;
      if (!result || typeof result !== "object" || !("user" in result) || !result.user?.id) return;
      // Only a successful authenticated password change completes setup.
      // Resetting a password or signing in via another provider cannot bypass it.
      await pool.query("DELETE FROM tm_password_setup WHERE user_id=$1", [result.user.id]);
    }),
  };
}
