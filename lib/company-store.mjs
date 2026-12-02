import { createHash, randomBytes, randomUUID } from "node:crypto";
import { membership, transaction, WorkspaceError } from "./workspace-store.mjs";

const fail = (status, message) => {
  throw new WorkspaceError(status, message);
};
const fields = (body, allowed) => {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !allowed.includes(key))
  )
    fail(400, "Unexpected request fields.");
};
const clean = (value, max) =>
  typeof value === "string" && value.trim() && value.trim().length <= max
    ? value.trim()
    : fail(400, "Check the required fields.");
const hash = (token) => createHash("sha256").update(token).digest("hex");
async function verifiedUser(db, userId) {
  const user = (
    await db.query('SELECT id,email,"emailVerified" FROM "user" WHERE id=$1', [
      userId,
    ])
  ).rows[0];
  if (!user?.emailVerified)
    fail(
      403,
      "Verify your email before creating or joining a company. You can also use a verified Google account.",
    );
  return user;
}
async function companyAdmin(db, companyId, userId) {
  const actor = await membership(db, companyId, userId, true);
  if (actor.role !== "Admin")
    fail(403, "Company administrator access required.");
  return actor;
}
async function audit(db, companyId, userId, action, target) {
  await db.query(
    "INSERT INTO tm_audit(workspace_id,actor_id,action,target_id,details) VALUES ($1,$2,$3,$4,'{}')",
    [companyId, userId, action, target],
  );
}

export async function listCompanies(pool, userId) {
  return transaction(pool, async (db) => {
    const items = (
      await db.query(
        `SELECT w.id,w.name,w.slug,w.logo_url,w.owner_user_id,w.suspended,w.version,m.role
      FROM tm_membership m JOIN tm_workspace w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.active ORDER BY w.name,w.id`,
        [userId],
      )
    ).rows;
    const requests = (
      await db.query(
        `SELECT w.name,w.slug FROM tm_join_request r JOIN tm_workspace w ON w.id=r.workspace_id
      WHERE r.user_id=$1 AND NOT EXISTS(SELECT 1 FROM tm_membership m WHERE m.workspace_id=r.workspace_id AND m.user_id=r.user_id) ORDER BY r.created_at DESC`,
        [userId],
      )
    ).rows;
    const user = (
      await db.query('SELECT email,"emailVerified" FROM "user" WHERE id=$1', [
        userId,
      ])
    ).rows[0];
    const platformAdmin = Boolean(
      (
        await db.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1", [
          userId,
        ])
      ).rowCount,
    );
    return {
      items,
      requests,
      email: user?.email || "",
      emailVerified: Boolean(user?.emailVerified),
      platformAdmin,
    };
  });
}

export async function resolveCompany(pool, userId, selectedId, expectedId) {
  return transaction(pool, async (db) => {
    let id = selectedId;
    if (!id) {
      const choices = (
        await db.query(
          `SELECT m.workspace_id FROM tm_membership m JOIN tm_workspace w ON w.id=m.workspace_id
        WHERE m.user_id=$1 AND m.active AND NOT w.suspended ORDER BY m.workspace_id LIMIT 2`,
          [userId],
        )
      ).rows;
      if (!choices.length)
        fail(
          403,
          "You do not have active access to a company. Choose or join a company to continue.",
        );
      if (choices.length > 1) fail(403, "Choose a company to continue.");
      id = choices[0].workspace_id;
    }
    if (expectedId && expectedId !== id)
      fail(
        409,
        "Your company selection changed in another tab. Open Companies and select the company again before continuing.",
      );
    await membership(db, id, userId, "share");
    return id;
  });
}

export async function createCompany(pool, userId, body) {
  fields(body, ["name", "slug"]);
  const name = clean(body.name, 120),
    slug = clean(body.slug, 63).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug))
    fail(
      400,
      "Use 3–63 lowercase letters, numbers or hyphens for the company address.",
    );
  return transaction(pool, async (db) => {
    await verifiedUser(db, userId);
    // Lock the identity so parallel requests cannot bypass the pilot creation limit.
    await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId]);
    const count = (
      await db.query(
        "SELECT count(*)::int AS count FROM tm_workspace WHERE owner_user_id=$1",
        [userId],
      )
    ).rows[0].count;
    if (count >= 5)
      fail(
        409,
        "You can own up to five companies during the pilot. Contact support to add another.",
      );
    const id = randomUUID();
    const company = (
      await db.query(
        "INSERT INTO tm_workspace(id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4) RETURNING id,name,slug",
        [id, name, slug, userId],
      )
    ).rows[0];
    await db.query(
      "INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ($1,$2,'Admin')",
      [id, userId],
    );
    await audit(db, id, userId, "company.created", id);
    return company;
  });
}

export async function requestCompanyAccess(pool, userId, body) {
  fields(body, ["slug"]);
  const slug = clean(body.slug, 63).toLowerCase();
  return transaction(pool, async (db) => {
    await verifiedUser(db, userId);
    const company = (
      await db.query(
        "SELECT id FROM tm_workspace WHERE slug=$1 AND NOT suspended FOR SHARE",
        [slug],
      )
    ).rows[0];
    if (!company)
      fail(
        404,
        "Company not found. Check the company address or ask its administrator for an invitation.",
      );
    const prior = (
      await db.query(
        "SELECT active FROM tm_membership WHERE workspace_id=$1 AND user_id=$2",
        [company.id, userId],
      )
    ).rows[0];
    if (prior)
      fail(
        409,
        prior.active
          ? "You already belong to this company."
          : "Your company access is inactive. Contact its administrator.",
      );
    const count = (
      await db.query(
        "SELECT count(*)::int AS count FROM tm_join_request WHERE user_id=$1",
        [userId],
      )
    ).rows[0].count;
    if (count >= 20)
      fail(429, "Too many pending requests. Contact a company administrator.");
    await db.query(
      "INSERT INTO tm_join_request(workspace_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [company.id, userId],
    );
    return { requested: true };
  });
}

export async function listInvitations(pool, companyId, userId, cursor) {
  return transaction(pool, async (db) => {
    const actor = await membership(db, companyId, userId, "share");
    if (actor.role !== "Admin")
      fail(403, "Company administrator access required.");
    if (cursor && !/^[0-9a-f-]{36}$/.test(cursor))
      fail(400, "Invalid invitation cursor.");
    const rows = (
      await db.query(
        `SELECT id,email,role,expires_at,accepted_at,revoked_at FROM tm_invitation
      WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id>$2::uuid) ORDER BY id LIMIT 51`,
        [companyId, cursor || null],
      )
    ).rows;
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49].id : null,
    };
  });
}

export async function inviteToCompany(pool, companyId, userId, body) {
  fields(body, ["email", "role"]);
  const email = clean(body.email, 254).toLowerCase(),
    role = body.role || "Member";
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !["Admin", "Manager", "Member"].includes(role)
  )
    fail(400, "Choose a valid email address and role.");
  return transaction(pool, async (db) => {
    await companyAdmin(db, companyId, userId);
    const count = (
      await db.query(
        "SELECT count(*)::int AS count FROM tm_invitation WHERE workspace_id=$1 AND created_at>now()-interval '1 hour'",
        [companyId],
      )
    ).rows[0].count;
    if (count >= 50)
      fail(429, "Invitation limit reached. Try again in an hour.");
    await db.query(
      "UPDATE tm_invitation SET revoked_at=now() WHERE workspace_id=$1 AND email=$2 AND accepted_at IS NULL AND revoked_at IS NULL",
      [companyId, email],
    );
    const token = randomBytes(32).toString("base64url"),
      id = randomUUID();
    await db.query(
      "INSERT INTO tm_invitation(id,workspace_id,email,role,token_hash,created_by,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+interval '7 days')",
      [id, companyId, email, role, hash(token), userId],
    );
    await audit(db, companyId, userId, "invitation.created", id);
    // Only the creating administrator receives the token; lists never return it.
    return { id, path: `/invite#${token}` };
  });
}

export async function revokeInvitation(pool, companyId, userId, id) {
  return transaction(pool, async (db) => {
    await companyAdmin(db, companyId, userId);
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id))
      fail(400, "Invalid invitation.");
    const result = await db.query(
      "UPDATE tm_invitation SET revoked_at=now() WHERE workspace_id=$1 AND id=$2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id",
      [companyId, id],
    );
    if (!result.rowCount) fail(404, "Invitation not found or already used.");
    await audit(db, companyId, userId, "invitation.revoked", id);
    return { revoked: true };
  });
}

export async function acceptInvitation(pool, userId, body) {
  fields(body, ["token"]);
  const token = clean(body.token, 100);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token))
    fail(400, "This invitation is invalid or expired.");
  return transaction(pool, async (db) => {
    const user = await verifiedUser(db, userId);
    // Lock company before invitation, matching administrator mutation lock order.
    const candidate = (
      await db.query(
        "SELECT workspace_id FROM tm_invitation WHERE token_hash=$1",
        [hash(token)],
      )
    ).rows[0];
    if (!candidate) fail(400, "This invitation is invalid or expired.");
    const company = (
      await db.query(
        "SELECT id FROM tm_workspace WHERE id=$1 AND NOT suspended FOR UPDATE",
        [candidate.workspace_id],
      )
    ).rows[0];
    const invitation = (
      await db.query(
        "SELECT * FROM tm_invitation WHERE token_hash=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now() FOR UPDATE",
        [hash(token)],
      )
    ).rows[0];
    if (
      !company ||
      !invitation ||
      invitation.email !== user.email.toLowerCase()
    )
      fail(
        400,
        "This invitation is invalid, expired, or belongs to a different email address.",
      );
    const prior = (
      await db.query(
        "SELECT active FROM tm_membership WHERE workspace_id=$1 AND user_id=$2",
        [company.id, userId],
      )
    ).rows[0];
    if (!prior?.active)
      await db.query(
        `INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES ($1,$2,$3,true)
      ON CONFLICT(workspace_id,user_id) DO UPDATE SET role=EXCLUDED.role,active=true,version=tm_membership.version+1`,
        [company.id, userId, invitation.role],
      );
    await db.query("UPDATE tm_invitation SET accepted_at=now() WHERE id=$1", [
      invitation.id,
    ]);
    await db.query(
      "DELETE FROM tm_join_request WHERE workspace_id=$1 AND user_id=$2",
      [company.id, userId],
    );
    await audit(db, company.id, userId, "invitation.accepted", invitation.id);
    return { id: company.id };
  });
}

export async function transferCompanyOwner(pool, companyId, userId, body) {
  fields(body, ["userId", "version"]);
  return transaction(pool, async (db) => {
    await companyAdmin(db, companyId, userId);
    const company = (
      await db.query("SELECT * FROM tm_workspace WHERE id=$1", [companyId])
    ).rows[0];
    if (company.owner_user_id !== userId)
      fail(403, "Only the company owner can transfer ownership.");
    if (body.version !== company.version)
      fail(
        409,
        "Company settings changed. Refresh before transferring ownership.",
      );
    const target = clean(body.userId, 256);
    await verifiedUser(db, target);
    const member = (
      await db.query(
        "SELECT role FROM tm_membership WHERE workspace_id=$1 AND user_id=$2 AND active",
        [companyId, target],
      )
    ).rows[0];
    if (member?.role !== "Admin" || target === userId)
      fail(400, "Choose another active company administrator.");
    await db.query(
      "UPDATE tm_workspace SET owner_user_id=$2,version=version+1 WHERE id=$1",
      [companyId, target],
    );
    await audit(db, companyId, userId, "company.owner_transferred", target);
    return { transferred: true };
  });
}

export async function platformCompanies(pool, userId, query = {}) {
  return transaction(pool, async (db) => {
    if (
      !(
        await db.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1", [
          userId,
        ])
      ).rowCount
    )
      fail(403, "Platform administrator access required.");
    fields(query,["cursor","search","status"]);
    const {cursor}=query;
    const search=query.search===undefined?"":typeof query.search==="string"&&query.search.length<=120?query.search.trim().toLowerCase():fail(400,"Invalid company search.");
    const status=query.status||"all";
    if(!["all","active","paused"].includes(status))fail(400,"Invalid company status.");
    if (
      cursor !== undefined &&
      (typeof cursor !== "string" || cursor.length > 256)
    )
      fail(400, "Invalid cursor.");
    const rows = (
      await db.query(
        "SELECT id,name,slug,suspended,version FROM tm_workspace WHERE ($1='' OR id>$1) AND ($2='' OR strpos(lower(name || ' ' || slug),$2)>0) AND ($3='all' OR ($3='active' AND NOT suspended) OR ($3='paused' AND suspended)) ORDER BY id LIMIT 51",
        [cursor || "", search, status],
      )
    ).rows;
    return {
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49].id : null,
    };
  });
}

export async function setCompanySuspended(pool, userId, id, body) {
  fields(body, ["suspended", "version"]);
  if (
    typeof body.suspended !== "boolean" ||
    !Number.isSafeInteger(body.version)
  )
    fail(400, "Invalid company status.");
  return transaction(pool, async (db) => {
    if (
      !(
        await db.query(
          "SELECT 1 FROM tm_platform_admin WHERE user_id=$1 FOR SHARE",
          [userId],
        )
      ).rowCount
    )
      fail(403, "Platform administrator access required.");
    const result = await db.query(
      "UPDATE tm_workspace SET suspended=$2,version=version+1 WHERE id=$1 AND version=$3 RETURNING id",
      [clean(id, 256), body.suspended, body.version],
    );
    if (!result.rowCount) fail(409, "Company changed. Refresh the list.");
    await db.query(
      "INSERT INTO tm_platform_audit(actor_id,workspace_id,action) VALUES ($1,$2,$3)",
      [
        userId,
        id,
        body.suspended ? "company.suspended" : "company.reactivated",
      ],
    );
    return { updated: true };
  });
}
