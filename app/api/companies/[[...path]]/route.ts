import { cookies } from "next/headers";
import { authConfigured, getAuth } from "@/lib/auth";
import { pool } from "@/lib/auth-options.mjs";
import { passwordSetupRequired } from "@/lib/password-setup.mjs";
import { WorkspaceError } from "@/lib/workspace-store.mjs";
import { COMPANY_COOKIE, selectedCompany } from "@/lib/company-selection";
import {
  acceptInvitation,
  createCompany,
  closeAccessRequest,
  inviteToCompany,
  listCompanies,
  listInvitations,
  platformCompanies,
  requestCompanyAccess,
  resolveCompany,
  revokeInvitation,
  setCompanySuspended,
  setCompanyCode,
  transferCompanyOwner,
} from "@/lib/company-store.mjs";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
async function body(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new WorkspaceError(415, "Use application/json.");
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError(400, "JSON body required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        throw new WorkspaceError(413, "Request is too large.");
      }
      chunks.push(value);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new WorkspaceError(400, "Invalid JSON.");
    }
  } finally {
    reader.releaseLock();
  }
}
async function select(id: string) {
  (await cookies()).set(COMPANY_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: new URL(process.env.BETTER_AUTH_URL!).protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}
async function handle(
  request: Request,
  context: { params: Promise<{ path?: string[] }> },
) {
  try {
    if (!authConfigured())
      return json({ message: "Sign-in is being set up." }, 503);
    const session = await getAuth().api.getSession({
      headers: request.headers,
    });
    if (!session) return json({ message: "Sign in to continue." }, 401);
    if (await passwordSetupRequired(pool, session.user.id))
      return json({ code: "PASSWORD_CHANGE_REQUIRED", message: "Change your temporary password to continue." }, 403);
    const parts = (await context.params).path || [];
    const [action, id, detail] = parts;
    if (parts.length > 3) return json({ message: "Page not found." }, 404);
    const params = new URL(request.url).searchParams;
    const allowedQuery=action==="platform"?["cursor","search","status"]:action==="invitations"?["cursor"]:[];
    if ([...params.keys()].some((key) => !allowedQuery.includes(key)))
      return json({ message: "Unexpected query parameters." }, 400);
    if (request.method === "GET") {
      if (parts.length === 0)
        return json(await listCompanies(pool, session.user.id));
      if (parts.length === 1 && action === "platform")
        return json(
          await platformCompanies(
            pool,
            session.user.id,
            Object.fromEntries(params),
          ),
        );
      if (parts.length === 1 && action === "invitations")
        return json(
          await listInvitations(
            pool,
            await selectedCompany(
              session.user.id,
              request.headers.get("x-company-id"),
            ),
            session.user.id,
            params.get("cursor") || undefined,
          ),
        );
      return json({ message: "Page not found." }, 404);
    }
    if (
      request.headers.get("origin") !==
      new URL(process.env.BETTER_AUTH_URL!).origin
    )
      return json({ message: "Request origin is not allowed." }, 403);
    const data = await body(request);
    if (request.method === "POST") {
      if (parts.length === 0 || (parts.length === 1 && action === "platform")) {
        // Creating a customer company must not change the actor's selected
        // company or grant them access to that customer's business data.
        return json(await createCompany(pool, session.user.id, data),201);
      }
      if (parts.length === 1 && action === "select") {
        if (
          !data ||
          typeof data !== "object" ||
          Object.keys(data).length !== 1 ||
          typeof data.id !== "string" ||
          data.id.length > 256
        )
          return json({ message: "Choose a company." }, 400);
        const selected = await resolveCompany(pool, session.user.id, data.id);
        await select(selected);
        return json({ id: selected });
      }
      if (parts.length === 1 && action === "withdraw")
        return json(await closeAccessRequest(pool, session.user.id, data));
      if (parts.length === 1 && action === "join")
        return json(await requestCompanyAccess(pool, session.user.id, data));
      if (parts.length === 1 && action === "accept") {
        const result = await acceptInvitation(pool, session.user.id, data);
        await select(result.id);
        return json(result);
      }
      if (!request.headers.get("x-company-id"))
        return json(
          { message: "Refresh your company page before saving." },
          409,
        );
      const companyId = await selectedCompany(
        session.user.id,
        request.headers.get("x-company-id"),
      );
      if (parts.length === 1 && action === "reject")
        return json(await closeAccessRequest(pool, session.user.id, data, companyId));
      if (parts.length === 1 && action === "invitations")
        return json(
          await inviteToCompany(pool, companyId, session.user.id, data),
          201,
        );
      if (parts.length === 3 && action === "invitations" && detail === "revoke")
        return json(
          await revokeInvitation(pool, companyId, session.user.id, id),
        );
      if (parts.length === 1 && action === "transfer-owner")
        return json(
          await transferCompanyOwner(pool, companyId, session.user.id, data),
        );
    }
    if (request.method === "PATCH" && parts.length === 3 && action === "platform" && detail === "code")
      return json(await setCompanyCode(pool, session.user.id, id, data));
    if (
      request.method === "PATCH" &&
      parts.length === 2 &&
      action === "platform"
    )
      return json(await setCompanySuspended(pool, session.user.id, id, data));
    return json({ message: "Method not allowed." }, 405);
  } catch (error) {
    if (error instanceof WorkspaceError)
      return json({ message: error.message }, error.status);
    const code = (error as { code?: string }).code;
    if (code === "23505")
      return json(
        { message: "That company code is already in use. Choose another." },
        409,
      );
    if (["42P01", "42703"].includes(code || ""))
      return json(
        { message: "Company setup is pending. Contact your administrator." },
        503,
      );
    return json(
      { message: "Unable to complete the company request. Try again." },
      500,
    );
  }
}
export { handle as GET, handle as POST, handle as PATCH };
