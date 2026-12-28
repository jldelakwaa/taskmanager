import { createHash, randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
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

export async function readCompanyJoin(pool, userId, slug) {
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug))
    fail(400, "Enter a valid company code.");
  const company=(await pool.query(`SELECT w.id,w.name,w.slug,m.role,m.active,
    EXISTS(SELECT 1 FROM tm_join_request r WHERE r.workspace_id=w.id AND r.user_id=$1) AS requested,
    u.email,u."emailVerified" AS verified
    FROM tm_workspace w JOIN "user" u ON u.id=$1
    LEFT JOIN tm_membership m ON m.workspace_id=w.id AND m.user_id=$1
    WHERE w.slug=$2 AND NOT w.suspended`,[userId,slug])).rows[0];
  if (!company) fail(404,"Company not found. Check the code with your company administrator.");
  return company;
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
  const row=(await pool.query(`SELECT
    COALESCE((SELECT jsonb_agg(to_jsonb(company) ORDER BY company.name,company.id) FROM (
      SELECT w.id,w.name,w.slug,w.logo_url,w.owner_user_id,w.suspended,w.version,m.role
      FROM tm_membership m JOIN tm_workspace w ON w.id=m.workspace_id WHERE m.user_id=$1 AND m.active
    ) company),'[]'::jsonb) AS items,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'slug',w.slug) ORDER BY r.created_at DESC)
      FROM tm_join_request r JOIN tm_workspace w ON w.id=r.workspace_id WHERE r.user_id=$1
      AND NOT EXISTS(SELECT 1 FROM tm_membership m WHERE m.workspace_id=r.workspace_id AND m.user_id=r.user_id)),'[]'::jsonb) AS requests,
    COALESCE((SELECT email FROM "user" WHERE id=$1),'') AS email,
    COALESCE((SELECT "emailVerified" FROM "user" WHERE id=$1),false) AS "emailVerified",
    EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS "platformAdmin"`,[userId])).rows[0];
  return row;
}

// Selection is a read: one statement revalidates membership and service status.
// Writes still acquire their own live membership locks in the mutation transaction.
export async function resolveCompanyContext(pool, userId, selectedId, expectedId) {
  const context=(await pool.query(`WITH choices AS (
    SELECT m.workspace_id,m.role FROM tm_membership m JOIN tm_workspace w ON w.id=m.workspace_id
    WHERE m.user_id=$1 AND m.active AND NOT w.suspended AND m.role IN ('Admin','Member')
  ), totals AS (SELECT count(*)::int AS company_count FROM choices)
  SELECT totals.company_count,
    (SELECT workspace_id FROM choices WHERE workspace_id=$2 OR ($2::text IS NULL AND totals.company_count=1)) AS id,
    (SELECT role FROM choices WHERE workspace_id=$2 OR ($2::text IS NULL AND totals.company_count=1)) AS role,
    EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS platform_admin
  FROM totals`,[userId,selectedId || null])).rows[0];
  if (!selectedId && !context.company_count)
    fail(403,"You do not have active access to a company. Choose or join a company to continue.");
  if (!selectedId && context.company_count>1) fail(403,"Choose a company to continue.");
  if (expectedId && expectedId !== (selectedId || context.id))
    fail(409,"Your company selection changed in another tab. Open Companies and select the company again before continuing.");
  if (!context.id) fail(403,"You do not have active access to this workspace.");
  return {id:context.id,role:context.role,platformAdmin:context.platform_admin,companyCount:context.company_count};
}
export async function resolveCompany(pool, userId, selectedId, expectedId) {
  return (await resolveCompanyContext(pool,userId,selectedId,expectedId)).id;
}

export async function createCompany(pool, userId, body) {
  fields(body,["name","slug","email"]);
  const name=clean(body.name,120).replace(/\s+/g," ");
  const email=clean(body.email,254).toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400,"Enter a valid company email.");
  const explicitCode=body.slug!==undefined;
  let slug=explicitCode?clean(body.slug,63).toLowerCase():name.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,54).replace(/-$/g,"");
  if(!explicitCode && slug.length<3)slug="company-"+randomBytes(3).toString("hex");
  if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug)) fail(400,"Use 3–63 lowercase letters, numbers or hyphens for the company code.");
  return transaction(pool,async db=>{
    // Platform privilege is explicitly provisioned and does not depend on the
    // email delivery service. It never implicitly grants a company membership.
    if(!(await db.query("SELECT user_id FROM tm_platform_admin WHERE user_id=$1 FOR SHARE",[userId])).rowCount)
      fail(403,"Only Platform Admin can create companies.");
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["company-code:"+slug]);
    if((await db.query("SELECT 1 FROM tm_workspace WHERE slug=$1",[slug])).rowCount) {
      if(explicitCode)fail(409,"That company code is already in use.");
      slug=slug+"-"+randomBytes(3).toString("hex");
    }
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["company-admin:"+email]);
    let owner=(await db.query('SELECT id,"emailVerified" FROM "user" WHERE lower(email)=$1 FOR UPDATE',[email])).rows[0];
    let temporaryPassword;
    if(!owner) {
      const initial = randomBytes(18).toString("base64url");
      const password=await hashPassword(initial);
      const id=randomUUID();
      owner=(await db.query(`INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt")
        VALUES ($1,$2,$3,false,now(),now()) ON CONFLICT DO NOTHING RETURNING id,"emailVerified"`,[id,name.slice(0,80)+" Administrator",email])).rows[0];
      if(owner) {
        await db.query(`INSERT INTO "account"(id,"accountId","providerId","userId",password,"createdAt","updatedAt")
          VALUES ($1,$2,'credential',$2,$3,now(),now())`,[randomUUID(),owner.id,password]);
        await db.query("INSERT INTO tm_password_setup(user_id,initial_password_hash) VALUES ($1,$2)",[owner.id,password]);
        temporaryPassword=initial;
      } else owner=(await db.query('SELECT id,"emailVerified" FROM "user" WHERE lower(email)=$1 FOR UPDATE',[email])).rows[0];
    }
    if(!owner)fail(409,"The account changed. Try creating the company again.");
    if((await db.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1",[owner.id])).rowCount)
      fail(409,"Use a separate company email. The Platform Admin account cannot be a Company Admin.");
    if(!temporaryPassword && !owner.emailVerified && owner.id!==userId &&
      !(await db.query("SELECT 1 FROM tm_membership WHERE user_id=$1 AND active AND role='Admin' LIMIT 1",[owner.id])).rowCount)
      fail(403,"This existing account must verify its email before it can be assigned as Company Admin.");
    const id=randomUUID();
    const company=(await db.query("INSERT INTO tm_workspace(id,name,slug,owner_user_id) VALUES ($1,$2,$3,$4) RETURNING id,name,slug",[id,name,slug,owner.id])).rows[0];
    await db.query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ($1,$2,'Admin')",[id,owner.id]);
    await db.query("INSERT INTO tm_platform_audit(actor_id,workspace_id,action) VALUES ($1,$2,'company.created')",[userId,id]);
    return temporaryPassword ? {...company,adminAccountCreated:true,temporaryPassword} : {...company,adminAccountCreated:false};
  });
}

export async function closeAccessRequest(pool, actorId, body, adminCompanyId = null) {
  const reject = adminCompanyId !== null;
  fields(body, reject ? ["userId"] : ["companyId"]);
  const target = reject ? clean(body.userId, 256) : actorId;
  const companyId = reject ? adminCompanyId : clean(body.companyId, 256);
  return transaction(pool, async db => {
    if (reject) await companyAdmin(db, companyId, actorId);
    else await db.query("SELECT id FROM tm_workspace WHERE id=$1 FOR UPDATE", [companyId]);
    const result = await db.query(
      "DELETE FROM tm_join_request WHERE workspace_id=$1 AND user_id=$2 RETURNING user_id",
      [companyId, target],
    );
    if (!result.rowCount) fail(409, "This request is no longer pending. Refresh the page.");
    await audit(db, companyId, actorId, reject ? "access.rejected" : "access.withdrawn", target);
    return { closed: true };
  });
}

export async function requestCompanyAccess(pool, userId, body) {
  fields(body, ["slug"]);
  const slug = clean(body.slug, 63).toLowerCase();
  return transaction(pool, async (db) => {
    // Registration may submit a pending request before verification. saveMember
    // still requires verified email before approval, so this grants no access.
    if (!(await db.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE',[userId])).rowCount)
      fail(403,"Sign in before requesting company access.");
    const company = (
      await db.query(
        "SELECT id FROM tm_workspace WHERE slug=$1 AND NOT suspended FOR SHARE",
        [slug],
      )
    ).rows[0];
    if (!company)
      fail(
        404,
        "Company not found. Check the company code or ask its administrator for an invitation.",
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
    if ((await db.query("SELECT 1 FROM tm_join_request WHERE workspace_id=$1 AND user_id=$2",[company.id,userId])).rowCount)
      return { requested: true };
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
    !["Admin", "Member"].includes(role)
  )
    fail(400, "Choose a valid email address and role.");
  return transaction(pool, async (db) => {
    await companyAdmin(db, companyId, userId);
    if (role !== "Member") fail(409, "Invite members only. Use administrator handover to change the Company Admin.");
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
    if (invitation.role !== "Member") fail(409, "This administrator invitation is no longer supported. Ask for a member invitation.");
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

    const member = (
      await db.query(
        `SELECT m.role,u."emailVerified" FROM tm_membership m JOIN "user" u ON u.id=m.user_id
         WHERE m.workspace_id=$1 AND m.user_id=$2 AND m.active AND m.removed_at IS NULL`,
        [companyId, target],
      )
    ).rows[0];
    if (!member || target === userId)
      fail(400, "Choose another active member as the new Company Admin.");
    if (!member.emailVerified) fail(403,"The selected member must verify their email before becoming Company Admin.");
    if ((await db.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1",[target])).rowCount)
      fail(409,"The Platform Admin account must remain separate from company administration.");
    await db.query("UPDATE tm_membership SET role='Member',version=version+1 WHERE workspace_id=$1 AND user_id=$2",[companyId,userId]);
    await db.query("UPDATE tm_membership SET role='Admin',version=version+1 WHERE workspace_id=$1 AND user_id=$2",[companyId,target]);
    await db.query(
      "UPDATE tm_workspace SET owner_user_id=$2,version=version+1 WHERE id=$1",
      [companyId, target],
    );
    await audit(db, companyId, userId, "company.owner_transferred", target);
    return { transferred: true };
  });
}

export async function platformCompanyDetails(pool, userId, id) {
  const result=(await pool.query(`WITH permission AS (SELECT EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS allowed)
    SELECT permission.allowed, (SELECT to_jsonb(company) FROM (
      SELECT w.id,w.name,w.slug,w.suspended,w.version,u.name AS owner_name,u.email AS owner_email,
        u."emailVerified" AS owner_verified,
        EXISTS(SELECT 1 FROM tm_password_setup p WHERE p.user_id=w.owner_user_id) AS owner_setup_pending,
        EXISTS(SELECT 1 FROM tm_membership m WHERE m.workspace_id=w.id AND m.user_id=$1 AND m.active AND m.role='Admin') AS can_administer,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('name',a.name,'email',a.email) ORDER BY a.name,a.id)
          FROM tm_membership m JOIN "user" a ON a.id=m.user_id WHERE m.workspace_id=w.id AND m.active AND m.role='Admin'),'[]'::jsonb) AS administrators
      FROM tm_workspace w LEFT JOIN "user" u ON u.id=w.owner_user_id WHERE w.id=$2 AND permission.allowed
    ) company) AS company FROM permission`,[userId,id])).rows[0];
  if (!result.allowed) fail(403,"Platform administrator access required.");
  if (!result.company) fail(404,"Company not found.");
  return result.company;
}

export async function platformCompanies(pool, userId, query = {}) {
  fields(query,["cursor","search","status"]);
  const {cursor}=query;
  const search=query.search===undefined?"":typeof query.search==="string"&&query.search.length<=120?query.search.trim().toLowerCase():fail(400,"Invalid company search.");
  const status=query.status||"all";
  if(!["all","active","paused"].includes(status))fail(400,"Invalid company status.");
  if(cursor!==undefined && (typeof cursor!=="string"||cursor.length>256)) fail(400,"Invalid cursor.");
  const result=(await pool.query(`WITH permission AS (SELECT EXISTS(SELECT 1 FROM tm_platform_admin WHERE user_id=$1) AS allowed)
    SELECT permission.allowed, COALESCE((SELECT jsonb_agg(to_jsonb(company) ORDER BY company.id) FROM (
      SELECT id,name,slug,suspended,version FROM tm_workspace
      WHERE permission.allowed AND ($2='' OR id>$2) AND ($3='' OR strpos(lower(name || ' ' || slug),$3)>0)
      AND ($4='all' OR ($4='active' AND NOT suspended) OR ($4='paused' AND suspended)) ORDER BY id LIMIT 51
    ) company),'[]'::jsonb) AS items FROM permission`,[userId,cursor||"",search,status])).rows[0];
  if(!result.allowed) fail(403,"Platform administrator access required.");
  return {items:result.items.slice(0,50),nextCursor:result.items.length>50?result.items[49].id:null};
}

export async function setCompanyCode(pool, userId, id, body) {
  fields(body,["slug","version"]);
  const slug=clean(body.slug,63).toLowerCase();
  if(!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(slug))
    fail(400,"Use 3–63 lowercase letters, numbers or hyphens for the company code.");
  if(!Number.isSafeInteger(body.version)||body.version<1)fail(400,"Invalid company version.");
  return transaction(pool,async db=>{
    if(!(await db.query("SELECT user_id FROM tm_platform_admin WHERE user_id=$1 FOR SHARE",[userId])).rowCount)
      fail(403,"Only Platform Admin can change company codes.");
    const company=(await db.query("SELECT id,slug,version FROM tm_workspace WHERE id=$1 FOR UPDATE",[clean(id,256)])).rows[0];
    if(!company)fail(404,"Company not found.");
    if(company.version!==body.version)fail(409,"Company details changed. Reload the current code before saving again.");
    if(company.slug===slug)return {...company,updated:false};
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["company-code:"+slug]);
    if((await db.query("SELECT 1 FROM tm_workspace WHERE slug=$1 AND id<>$2",[slug,id])).rowCount)
      fail(409,"That company code is already in use. Choose another.");
    const updated=(await db.query("UPDATE tm_workspace SET slug=$2,version=version+1 WHERE id=$1 RETURNING id,slug,version",[id,slug])).rows[0];
    await db.query("INSERT INTO tm_platform_audit(actor_id,workspace_id,action) VALUES ($1,$2,'company.code_changed')",[userId,id]);
    return {...updated,updated:true};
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
