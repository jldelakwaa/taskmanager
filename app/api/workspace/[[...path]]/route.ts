import { authConfigured, getAuth } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { passwordSetupRequired } from "@/lib/password-setup.mjs";
import { listRecords, lookupAccount, mutateRecord, readWorkspaceSnapshot, readTask, readSeries, WorkspaceError } from "@/lib/workspace-store.mjs";
import { readNotifications, updateNotifications } from "@/lib/notification-store.mjs";
import { getSessionCookie } from "better-auth/cookies";
import { readActivity } from "@/lib/workspace-reports.mjs";
import { selectedCompany } from "@/lib/company-selection";

const json = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
});

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError(400, "JSON body required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new WorkspaceError(413, "Request is too large.");
      }
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { throw new WorkspaceError(400, "Invalid JSON."); }
  } finally { reader.releaseLock(); }
}

async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  try {
    if (!authConfigured()) return json({ message: "Workspace configuration is incomplete." }, 503);
    if (!getSessionCookie(request.headers)) return json({ message: "Sign in to continue." }, 401);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ message: "Sign in to continue." }, 401);
    if (await passwordSetupRequired(pool, session.user.id))
      return json({ code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password to continue." }, 403);
    const expectedCompany=request.headers.get("x-company-id");
    if(request.method!=="GET"&&!expectedCompany) return json({message:"Refresh the company page before saving."},409);
    const workspaceId = await selectedCompany(session.user.id,expectedCompany);
    const parts = (await context.params).path ?? [];
    const [resource = "workspace", id] = parts;
    if (parts.length > 2 || !["workspace", "members", "directory", "projects", "tasks", "activity", "member-lookup", "report", "history", "accounts", "snapshot", "notifications", "resources", "operations"].includes(resource)) {
      return json({ message: "Resource not found." }, 404);
    }
    if (request.method === "GET") {
      if (resource === "tasks" && id && new URL(request.url).searchParams.get("series")==="following")
        return json(await readSeries(pool,workspaceId,session.user.id,id));
      if (resource === "tasks" && id) return json(await readTask(pool,workspaceId,session.user.id,id));
      if (id) return json({ message: "Use the paginated collection endpoint." }, 404);
      const query = Object.fromEntries(new URL(request.url).searchParams);
      if (resource === "operations") return json(await listRecords(pool,workspaceId,session.user.id,resource));
      if (resource === "notifications") return json(await readNotifications(pool,workspaceId,session.user.id,query));
      if (resource === "snapshot") {
        if (Object.keys(query).some(key => key !== "month")) return json({ message: "Unexpected query parameters." }, 400);
        return json(await readWorkspaceSnapshot(pool, workspaceId, session.user.id,query));
      }
      if (["report", "history"].includes(resource)) return json(await readActivity(pool, workspaceId, session.user.id, resource, query));
      if (Object.keys(query).some(key => !(resource === "resources" ? ["date"] : resource === "accounts" ? ["limit", "cursor", "status", "search"] : resource === "tasks" ? ["limit", "cursor", "archived", "project"] : ["limit", "cursor"]).includes(key))) return json({ message: "Unexpected query parameters." }, 400);
      return json(await listRecords(pool, workspaceId, session.user.id, resource, query));
    }
    // Cookie-authenticated mutations must originate from the app, including API callers.
    const origin = request.headers.get("origin");
    const allowedOrigin = new URL(process.env.BETTER_AUTH_URL!).origin;
    if (origin !== allowedOrigin) return json({ message: "Request origin is not allowed." }, 403);
    const validPath = resource === "notifications" && request.method === "PATCH" ? true : request.method === "POST"
      ? !id && ["tasks", "projects", "member-lookup","resources"].includes(resource)
      : request.method === "PUT"
        ? Boolean(id) && resource === "members"
        : resource === "workspace" ? !id : Boolean(id) && ["tasks", "projects", "members","resources"].includes(resource);
    if (!validPath) return json({ message: "Method not allowed for this resource." }, 405);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ message: "Use application/json." }, 415);
    const body = await readBody(request);
    if (resource === "notifications") return json(await updateNotifications(pool,workspaceId,session.user.id,id,body));
    if (resource === "member-lookup") return json(await lookupAccount(pool, workspaceId, session.user.id, body));
    return json(await mutateRecord(pool, workspaceId, session.user.id, resource, id, body), request.method === "POST" ? 201 : 200);
  } catch (error) {
    if (error instanceof WorkspaceError) return json({ message: error.message }, error.status);
    const code = (error as { code?: string }).code;
    if (code === "23505") return json({ message: "This record already exists." }, 409);
    if (code === "23503") return json({ message: "A referenced record is unavailable." }, 400);
    if (["42P01", "42703"].includes(code ?? "")) return json({ message: "Workspace database setup is incomplete." }, 503);
    return json({ message: "The workspace request could not be completed. Try again." }, 500);
  }
}

export { handle as GET, handle as POST, handle as PATCH, handle as PUT };
