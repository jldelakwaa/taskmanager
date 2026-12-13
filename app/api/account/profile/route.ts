import { getSessionCookie } from "better-auth/cookies";
import { authConfigured, getAuth } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { passwordSetupRequired } from "@/lib/password-setup.mjs";
import { readUserProfile, saveUserProfile } from "@/lib/user-profile.mjs";
import { WorkspaceError } from "@/lib/workspace-store.mjs";

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
async function handle(request: Request) {
  try {
    if (!authConfigured()) return json({ message: "Account settings are unavailable." }, 503);
    if (!getSessionCookie(request.headers)) return json({ message: "Sign in to continue." }, 401);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ message: "Sign in to continue." }, 401);
    if (await passwordSetupRequired(pool, session.user.id)) return json({ message: "Change your temporary password first." }, 403);
    if (request.method === "GET") return json(await readUserProfile(pool, session.user.id));
    if (request.headers.get("origin") !== new URL(process.env.BETTER_AUTH_URL!).origin) return json({ message: "Request origin is not allowed." }, 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ message: "Use application/json." }, 415);
    const reader = request.body?.getReader();
    if (!reader) return json({ message: "JSON body required." }, 400);
    const chunks: Uint8Array[] = []; let size = 0;
    try { while (true) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > 4096) { await reader.cancel(); return json({ message: "Request is too large." }, 413); } chunks.push(value); } } finally { reader.releaseLock(); }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return json({ message: "Invalid JSON." }, 400); }
    return json(await saveUserProfile(pool, session.user.id, body));
  } catch (error) {
    return error instanceof WorkspaceError ? json({ message: error.message }, error.status) : json({ message: "Unable to save account settings." }, 500);
  }
}
export { handle as GET, handle as PATCH };
