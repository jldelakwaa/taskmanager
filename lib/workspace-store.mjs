import {projectWbsNumbers, sortProjectTasks, nextProjectWbs, moveProjectRow} from "./project-order.mjs";
import {readSchedule,saveResource,syncDispatch,repeatTask} from "./dispatch-store.mjs";
import { checklistStatus } from "./task-checklist-status.mjs";
import { isTaskColor } from "./task-color-values.mjs";
import { createHash, randomUUID } from "node:crypto";
import { validateRichDocument, richTextPlainText } from "./task-rich-text.mjs";

import { WorkspaceError } from "./workspace-errors.mjs";
export { WorkspaceError } from "./workspace-errors.mjs";
import { taskPeriodSql, summarySql, validatePeriodMonth } from "./workspace-period.mjs";
import { currentReminderSql, emitTaskNotifications } from "./notification-store.mjs";

const fail = (status, message) => { throw new WorkspaceError(status, message); };
const text = (value, max, required = true) => {
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) fail(400, "Invalid text field.");
  return value.trim();
};
const enumValue = (value, choices) => choices.includes(value) ? value : fail(400, "Invalid field value.");
const uuid = value => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : fail(400, "Invalid record ID.");
const nullableDate = value => {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1 || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(400, "Invalid date.");
  return value;
};
const instant = value => {
  if (value === null) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) fail(400, "Use a timestamp with a timezone.");
  nullableDate(value.slice(0, 10));
  if (Number(value.slice(11, 13)) > 23) fail(400, "Invalid timestamp hour.");
  return new Date(value).toISOString();
};
function fields(body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => !allowed.includes(key))) fail(400, "Unexpected request fields.");
}
function version(body, old) {
  if (!Number.isSafeInteger(body.version) || body.version !== old.version) fail(409, "This record changed. Reload before saving again.");
}
function canManage(actor) { if (actor.role !== "Admin") fail(403, "Company administrator access required."); }
function isAdmin(actor) { if (actor.role !== "Admin") fail(403, "Administrator access required."); }

export async function transaction(pool, callback) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

// Check live membership for the selected company on every request.
export async function membership(db, workspaceId, userId, lock = false) {
  if (lock) await db.query(`SELECT id FROM tm_workspace WHERE id=$1 ${lock === "share" ? "FOR SHARE" : "FOR UPDATE"}`, [workspaceId]);
  const member = (await db.query("SELECT m.* FROM tm_membership m JOIN tm_workspace w ON w.id=m.workspace_id WHERE m.workspace_id=$1 AND m.user_id=$2 AND m.active AND NOT w.suspended", [workspaceId, userId])).rows[0];
  if (!member || !["Admin", "Member"].includes(member.role)) fail(403, "You do not have active access to this workspace.");
  return member;
}

// A single statement gives page access a consistent membership/settings snapshot
// without opening a transaction or locking records just to render a page.
export async function readWorkspaceAccess(pool, workspaceId, userId) {
  const access = (await pool.query(`
    SELECT m.role, w.timezone
    FROM tm_membership m JOIN tm_workspace w ON w.id = m.workspace_id
    WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.active AND NOT w.suspended
  `, [workspaceId, userId])).rows[0];
  if (!access) fail(403, "You do not have active access to this workspace.");
  return access;
}

// One MVCC snapshot checks membership and reads the initial data together.
// This avoids repeating session checks and five-query list transactions for
// each part of the initial screen over a distant database connection.
export async function readWorkspaceSnapshot(pool, workspaceId, userId, query = {}) {
  const month = validatePeriodMonth(query.month);
  const result = (await pool.query(`
    SELECT jsonb_build_object(
      'period', jsonb_build_object('month',to_char(period.month_start,'YYYY-MM'),'from',period.from_date::text,'to',period.to_date::text),
      'summary', (${summarySql()}),
      'notificationUnread', (SELECT count(*)::int FROM tm_notification n JOIN tm_task nt ON nt.id=n.task_id AND nt.workspace_id=n.workspace_id WHERE n.workspace_id=w.id AND n.user_id=viewer.user_id AND n.read_at IS NULL AND nt.archived_at IS NULL AND ${currentReminderSql("nt")} AND (viewer.role='Admin' OR nt.assignee_id=viewer.user_id)),
      'workspace', to_jsonb(w) || jsonb_build_object(
        'pending_requests', CASE WHEN viewer.role='Admin' THEN (
          SELECT count(*)::int FROM tm_join_request r WHERE r.workspace_id=w.id
          AND NOT EXISTS (SELECT 1 FROM tm_membership m WHERE m.workspace_id=w.id AND m.user_id=r.user_id)
        ) END,
        'viewer', jsonb_build_object('userId', viewer.user_id, 'role', viewer.role)),
      'members', COALESCE((
        SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'user_id', m.user_id, 'name', u.name, 'role', m.role, 'active', m.active,
          'owner_eligibility', CASE WHEN viewer.role='Admin' AND m.active AND m.user_id<>viewer.user_id THEN
            CASE WHEN EXISTS (SELECT 1 FROM tm_platform_admin pa WHERE pa.user_id=m.user_id) THEN 'platform'
              WHEN NOT u."emailVerified" THEN 'unverified' ELSE 'eligible' END END,
          'email', CASE WHEN viewer.role='Admin' THEN u.email END,
          'version', CASE WHEN viewer.role='Admin' THEN m.version END,
          'birthday_month', CASE WHEN m.active AND profile.share_birthday THEN profile.birthday_month END,
          'birthday_day', CASE WHEN m.active AND profile.share_birthday THEN profile.birthday_day END
        )) ORDER BY m.user_id)
        FROM tm_membership m JOIN "user" u ON u.id=m.user_id LEFT JOIN tm_user_profile profile ON profile.user_id=m.user_id WHERE m.workspace_id=w.id AND m.removed_at IS NULL
      ), '[]'::jsonb),
      'projects', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM tm_project p WHERE p.workspace_id=w.id), '[]'::jsonb),
      'tasks', COALESCE((
        SELECT jsonb_agg(to_jsonb(t) || jsonb_build_object('due_date', t.due_date::text, 'all_day_date', t.all_day_date::text) ORDER BY t.id)
        FROM tm_task t WHERE t.workspace_id=w.id AND t.archived_at IS NULL
          AND (viewer.role='Admin' OR t.assignee_id=viewer.user_id)
          AND ${taskPeriodSql('period.from_date', 'period.to_date')}
      ), '[]'::jsonb)
    ) AS data
    FROM tm_workspace w JOIN tm_membership viewer ON viewer.workspace_id=w.id
    CROSS JOIN LATERAL (SELECT COALESCE($3::date,date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date) AS month_start) current_period
    CROSS JOIN LATERAL (SELECT current_period.month_start, current_period.month_start - 6 AS from_date, current_period.month_start + 41 AS to_date) period
    WHERE w.id=$1 AND viewer.user_id=$2 AND viewer.active AND NOT w.suspended
  `, [workspaceId, userId, month ? `${month}-01` : null])).rows[0];
  if (!result) fail(403, "You do not have active access to this workspace.");
  return result.data;
}

async function audit(db, actor, action, target, details) {
  await db.query("INSERT INTO tm_audit(workspace_id,actor_id,action,target_id,details) VALUES ($1,$2,$3,$4,$5)", [actor.workspace_id, actor.user_id, action, target, JSON.stringify(details)]);
}

export async function bootstrapWorkspace(pool, userId, workspaceId = "coliconstruct") {
  return transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(728419022)");
    if (!(await db.query('SELECT id FROM "user" WHERE id=$1', [userId])).rowCount) fail(400, "The administrator must be an existing auth user.");
    if ((await db.query("SELECT 1 FROM tm_platform_admin WHERE user_id=$1",[userId])).rowCount)
      fail(409,"Use a separate account for Company Admin.");
    const current = (await db.query("SELECT user_id FROM tm_membership WHERE workspace_id=$1 AND role='Admin' AND removed_at IS NULL", [workspaceId])).rows[0];
    if (current && current.user_id !== userId) {
      if ((await db.query("SELECT 1 FROM tm_membership WHERE workspace_id=$1 AND user_id=$2",[workspaceId,userId])).rowCount) return {created:false};
      fail(409, "This company already has its Company Admin. Use administrator handover to replace them.");
    }
    const slug = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(workspaceId) ? workspaceId : `company-${createHash('md5').update(workspaceId).digest('hex')}`;
    await db.query("INSERT INTO tm_workspace(id,name,slug,owner_user_id,logo_url) VALUES ($1,'Coliconstruct',$2,$3,$4) ON CONFLICT DO NOTHING", [workspaceId,slug,userId,workspaceId==='coliconstruct'?'/brand/coliconstruct-logo.png':null]);
    const result = await db.query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ($1,$2,'Admin') ON CONFLICT DO NOTHING RETURNING *", [workspaceId, userId]);
    if (result.rowCount) await audit(db, result.rows[0], "workspace.bootstrap", userId, { role: "Admin" });
    return { created: Boolean(result.rowCount) };
  });
}

export async function listRecords(pool, workspaceId, userId, resource, query = {}) {
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId, "share");
    if (resource === "operations") {
      isAdmin(actor);
      const result = await db.query(`WITH resources AS (
        SELECT r.kind, r.details->>'driver'='true' AS driver, NOT EXISTS (
          SELECT 1 FROM tm_booking b WHERE b.workspace_id=r.workspace_id AND b.resource_id=r.id
            AND b.starts_at<=now() AND b.ends_at>now()
        ) AS free FROM tm_resource r WHERE r.workspace_id=$1 AND r.active AND r.kind IN ('person','vehicle')
      ), local_day AS (
        SELECT timezone,(now() AT TIME ZONE timezone)::date AS today FROM tm_workspace WHERE id=$1
      )
      SELECT
        (SELECT count(*)::int FROM resources WHERE free AND kind='person') AS workers,
        (SELECT count(*)::int FROM resources WHERE free AND kind='person' AND driver) AS drivers,
        (SELECT count(*)::int FROM resources WHERE free AND kind='vehicle') AS vehicles,
        (SELECT count(*)::int FROM tm_join_request r WHERE workspace_id=$1 AND NOT EXISTS
          (SELECT 1 FROM tm_membership m WHERE m.workspace_id=r.workspace_id AND m.user_id=r.user_id)) AS pending,
        to_char(now() AT TIME ZONE timezone,'HH24:MI') AS clock,timezone,today::text,
        COALESCE((SELECT json_agg(json_build_object(
          'id',t.id,'title',t.title,'time',to_char(t.scheduled_start AT TIME ZONE timezone,'HH24:MI'),
          'client',t.dispatch->>'client','status',t.status,'assignee',u.name
        ) ORDER BY t.scheduled_start NULLS FIRST,t.title,t.id)
        FROM tm_task t LEFT JOIN "user" u ON u.id=t.assignee_id
        WHERE t.workspace_id=$1 AND t.archived_at IS NULL AND
          ((t.scheduled_start < ((today+1)::timestamp AT TIME ZONE timezone) AND
            t.scheduled_end > (today::timestamp AT TIME ZONE timezone)) OR
           (t.all_day_date<=today AND COALESCE(t.due_date,t.all_day_date)>=today))), '[]'::json) AS jobs
      FROM local_day`,[workspaceId]);
      return result.rows[0];
    }
    if (resource === "resources") { isAdmin(actor); return readSchedule(db,workspaceId,query.date); }
    const limit = Number(query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, "Limit must be between 1 and 100.");
    if (resource === "accounts") {
      isAdmin(actor);
      const status = enumValue(query.status ?? "pending", ["pending", "inactive", "active", "all"]);
      const search = query.search ? text(query.search, 254).toLowerCase() : "";
      const cursor = query.cursor ? text(query.cursor, 256) : "";
      const rows = (await db.query(`
        SELECT u.id, u.name, u.email, u."emailVerified" AS email_verified,
          u."createdAt" AS created_at, m.role, m.version,
          CASE WHEN m.user_id IS NULL THEN 'pending' WHEN m.active THEN 'active' ELSE 'inactive' END AS status,
          ARRAY(SELECT DISTINCT a."providerId" FROM "account" a WHERE a."userId"=u.id ORDER BY a."providerId") AS providers
        FROM "user" u
        LEFT JOIN tm_membership m ON m.user_id=u.id AND m.workspace_id=$1
        WHERE (m.user_id IS NOT NULL OR EXISTS (SELECT 1 FROM tm_join_request r WHERE r.workspace_id=$1 AND r.user_id=u.id))
          AND m.removed_at IS NULL
          AND ($2='' OR strpos(lower(u.name || ' ' || u.email), $2)>0)
          AND ($3='' OR u.id>$3)
          AND ($4='all' OR ($4='pending' AND m.user_id IS NULL)
            OR ($4='inactive' AND m.active=false) OR ($4='active' AND m.active=true))
        ORDER BY u.id LIMIT $5
      `, [workspaceId, search, cursor, status, limit + 1])).rows;
      const items = rows.slice(0, limit);
      return { items, nextCursor: rows.length > limit ? items.at(-1).id : null };
    }
    if (resource === "workspace") return { ...(await db.query("SELECT * FROM tm_workspace WHERE id=$1", [workspaceId])).rows[0], viewer: { userId, role: actor.role } };
    const values = [workspaceId];
    let sql;
    if (resource === "directory") {
      sql = 'SELECT m.user_id, m.role, m.active, u.name FROM tm_membership m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=$1 AND m.removed_at IS NULL';
      if (query.cursor) { values.push(text(query.cursor, 256)); sql += ` AND m.user_id > $${values.length}`; }
      sql += " ORDER BY m.user_id";
    } else if (resource === "members") {
      isAdmin(actor);
      sql = 'SELECT m.*, u.name, u.email FROM tm_membership m JOIN "user" u ON u.id=m.user_id WHERE m.workspace_id=$1 AND m.removed_at IS NULL';
      if (query.cursor) { values.push(text(query.cursor, 256)); sql += ` AND m.user_id > $${values.length}`; }
      sql += " ORDER BY m.user_id";
    } else if (resource === "projects") {
      sql = "SELECT * FROM tm_project WHERE workspace_id=$1";
      if (query.cursor) { values.push(uuid(query.cursor)); sql += ` AND id > $${values.length}`; }
      sql += " ORDER BY id";
    } else if (resource === "tasks") {
      sql = "SELECT *, due_date::text AS due_date, all_day_date::text AS all_day_date FROM tm_task WHERE workspace_id=$1";
      if (query.project !== undefined) {
        canManage(actor);
        const projectId=uuid(query.project);
        if (!(await db.query("SELECT id FROM tm_project WHERE workspace_id=$1 AND id=$2",[workspaceId,projectId])).rowCount) fail(404,"Project not found.");
        if (query.archived === "true") fail(400,"Project task lists show current records only.");
        values.push(projectId);sql += ` AND project_id=$${values.length} AND archived_at IS NULL`;
      }

      if (query.archived !== undefined) {
        canManage(actor);
        if (!["true", "false"].includes(query.archived)) fail(400, "Invalid archive filter.");
        sql += query.archived === "true" ? " AND archived_at IS NOT NULL" : " AND archived_at IS NULL";
      }
      if (actor.role !== "Admin") { values.push(userId); sql += ` AND assignee_id=$${values.length}`; }
      if (query.cursor) { values.push(uuid(query.cursor)); sql += ` AND id > $${values.length}`; }
      sql += " ORDER BY id";
    } else if (resource === "activity") {
      sql = "SELECT a.* FROM tm_activity a JOIN tm_task t ON t.id=a.task_id AND t.workspace_id=a.workspace_id WHERE a.workspace_id=$1";
      if (actor.role !== "Admin") { values.push(userId); sql += ` AND t.assignee_id=$${values.length}`; }
      if (query.cursor) {
        if (!/^\d+$/.test(query.cursor)) fail(400, "Invalid activity cursor.");
        values.push(query.cursor); sql += ` AND a.id > $${values.length}`;
      }
      sql += " ORDER BY a.id";
    } else fail(404, "Resource not found.");
    values.push(limit + 1);
    const rows = (await db.query(`${sql} LIMIT $${values.length}`, values)).rows;
    const items = rows.slice(0, limit);
    return { items, nextCursor: rows.length > limit ? String(["members", "directory"].includes(resource) ? items.at(-1).user_id : items.at(-1).id) : null };
  });
}

export async function lookupAccount(pool, workspaceId, userId, body) {
  fields(body, ["email"]);
  const email = text(body.email, 254).toLowerCase();
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId, "share");
    isAdmin(actor);
    const account = (await db.query(`SELECT u.id,u.name,u.email FROM "user" u WHERE lower(u.email)=$1 AND
      (EXISTS(SELECT 1 FROM tm_membership m WHERE m.workspace_id=$2 AND m.user_id=u.id AND m.removed_at IS NULL)
       OR EXISTS(SELECT 1 FROM tm_join_request r WHERE r.workspace_id=$2 AND r.user_id=u.id))`, [email,workspaceId])).rows[0];
    if (!account) fail(404, "No company member or access request matches this email. Send an invitation instead.");
    return account;
  });
}

export async function mutateRecord(pool, workspaceId, userId, resource, id, body) {
  return transaction(pool, async db => {
    // Directory and assignment changes stay exclusive. Progress-only requests share
    // the company lock and lock their task row, so independent checks can commit together.
    const progressOnly=resource === "tasks" && id && body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).every(key=>["status","subtasks","version"].includes(key));
    const actor = await membership(db, workspaceId, userId, progressOnly ? "share" : true);
    if (resource === "resources") { isAdmin(actor); return saveResource(db,actor,id,body); }
    if (resource === "tasks") return saveTask(db, actor, id, body);
    if (resource === "projects" && id && body?.moveTask) return moveProjectTask(db, actor, id, body);
    if (resource === "projects") return saveProject(db, actor, id, body);
    if (resource === "members") return saveMember(db, actor, id, body);
    if (resource === "workspace" && !id) return saveWorkspace(db, actor, body);
    fail(404, "Resource not found.");
  });
}

async function saveProject(db, actor, id, body) {
  canManage(actor);
  fields(body, ["name", "description", "descriptionDoc", "archived", "version", "managerId", "status", "startDate", "targetDate", "clientId", "clientName", "siteAddress", "construction"]);
  const previous = id ? (await db.query("SELECT *,start_date::text AS start_date,target_date::text AS target_date FROM tm_project WHERE workspace_id=$1 AND id=$2", [actor.workspace_id, uuid(id)])).rows[0] : null;
  if (id && !previous) fail(404, "Project not found.");
  if (previous) version(body, previous);
  if (body.archived !== undefined && typeof body.archived !== "boolean") fail(400, "Invalid archive flag.");
  if (body.construction !== undefined && typeof body.construction !== "boolean") fail(400, "Invalid construction flag.");
  const name = text(body.name ?? previous?.name, 120).replace(/\s+/g, " ");
  let descriptionDoc = body.descriptionDoc === undefined ? previous?.description_doc ?? null : body.descriptionDoc;
  if (body.descriptionDoc === undefined && body.description !== undefined && body.description !== previous?.description) descriptionDoc = null;
  if (descriptionDoc !== null) {
    try { descriptionDoc = validateRichDocument(descriptionDoc); } catch (error) { fail(400,error.message); }
  }
  const description = text(descriptionDoc ? richTextPlainText(descriptionDoc) : body.description ?? previous?.description ?? "",5000,false);
  const archived = body.archived === undefined ? previous?.archived_at ?? null : body.archived ? previous?.archived_at ?? new Date() : null;
  const manager=body.managerId===undefined ? previous?.manager_id ?? null : body.managerId===null ? null : text(body.managerId,256);
  if(manager && manager!==previous?.manager_id && !(await db.query("SELECT user_id FROM tm_membership WHERE workspace_id=$1 AND user_id=$2 AND active AND removed_at IS NULL",[actor.workspace_id,manager])).rowCount) fail(400,"Choose an active manager in this company.");
  const status=enumValue(body.status ?? previous?.status ?? "Planning",["Planning","In progress","On hold","Completed"]);
  const start=body.startDate===undefined ? previous?.start_date ?? null : nullableDate(body.startDate);
  const target=body.targetDate===undefined ? previous?.target_date ?? null : nullableDate(body.targetDate);
  if(start && target && target<start) fail(400,"Target finish must be on or after project start.");
  const clientId = body.clientId === undefined ? previous?.client_id ?? null : body.clientId === null ? null : uuid(body.clientId);
  let clientName = body.clientName ?? previous?.client_name ?? "";
  if (clientId) {
    const client = (await db.query(
      "SELECT name,active FROM tm_resource WHERE workspace_id=$1 AND id=$2 AND kind='client'",
      [actor.workspace_id,clientId],
    )).rows[0];
    if (!client || (!client.active && clientId !== previous?.client_id)) fail(400,"Choose an available client.");
    clientName = client.name;
  }
  const values=[actor.workspace_id,id ?? randomUUID(),name,description,archived,manager,status,start,target,text(clientName,160,false),text(body.siteAddress ?? previous?.site_address ?? "",500,false),body.construction ?? previous?.construction ?? true,descriptionDoc ? JSON.stringify(descriptionDoc) : null,clientId];
  const result = previous
    ? await db.query("UPDATE tm_project SET name=$3,description=$4,archived_at=$5,manager_id=$6,status=$7,start_date=$8,target_date=$9,client_name=$10,site_address=$11,construction=$12,description_doc=$13,client_id=$14,version=version+1 WHERE workspace_id=$1 AND id=$2 RETURNING *,start_date::text AS start_date,target_date::text AS target_date",values)
    : await db.query("INSERT INTO tm_project(workspace_id,id,name,description,archived_at,manager_id,status,start_date,target_date,client_name,site_address,construction,description_doc,client_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *,start_date::text AS start_date,target_date::text AS target_date",values);
  await audit(db, actor, previous ? "project.updated" : "project.created", result.rows[0].id, { before: previous, after: result.rows[0] });
  return result.rows[0];
}

async function saveMember(db, actor, id, body) {
  isAdmin(actor);
  fields(body, ["role", "active", "version"]);
  const target = text(id, 256);
  const previous = (await db.query("SELECT * FROM tm_membership WHERE workspace_id=$1 AND user_id=$2", [actor.workspace_id, target])).rows[0];
  if (previous?.removed_at) fail(404, "This account was removed.");
  if (previous) version(body, previous);
  if (body.active !== undefined && typeof body.active !== "boolean") fail(400, "Invalid active flag.");
  const role = enumValue(body.role ?? previous?.role ?? "Member", ["Admin", "Member"]);
  const active = body.active ?? previous?.active ?? true;
  const company = (await db.query("SELECT owner_user_id FROM tm_workspace WHERE id=$1", [actor.workspace_id])).rows[0];
  if (company.owner_user_id === target && (!active || role !== "Admin")) fail(409, "Transfer company ownership before changing the owner's access.");
  if (!previous) {
    const request=(await db.query('SELECT r.user_id,u."emailVerified" FROM tm_join_request r JOIN "user" u ON u.id=r.user_id WHERE r.workspace_id=$1 AND r.user_id=$2', [actor.workspace_id,target])).rows[0];
    if(!request) fail(403,"This account has not requested access to your company. Send an invitation instead.");
    if(!request.emailVerified) fail(403,"This account must verify its email before company access can be approved.");
  }
  if (role === "Admin" && company.owner_user_id !== target)
    fail(409, "Each company has one Company Admin. Use administrator handover to replace the current admin.");
  if (previous?.active && previous.role === "Admin" && (!active || role !== "Admin")) {
    const count = (await db.query("SELECT count(*)::int AS count FROM tm_membership WHERE workspace_id=$1 AND active AND role='Admin'", [actor.workspace_id])).rows[0].count;
    if (count <= 1) fail(409, "Keep at least one active administrator.");
  }
  if (!(await db.query('SELECT id FROM "user" WHERE id=$1', [target])).rowCount) fail(400, "Choose an existing registered account.");
  const result = previous
    ? await db.query("UPDATE tm_membership SET role=$3,active=$4,version=version+1 WHERE workspace_id=$1 AND user_id=$2 RETURNING *", [actor.workspace_id, target, role, active])
    : await db.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES ($1,$2,$3,$4) RETURNING *", [actor.workspace_id, target, role, active]);
  await db.query("DELETE FROM tm_join_request WHERE workspace_id=$1 AND user_id=$2", [actor.workspace_id,target]);
  if (!active && !(await db.query("SELECT 1 FROM tm_membership WHERE user_id=$1 AND active",[target])).rowCount) await db.query('DELETE FROM "session" WHERE "userId"=$1', [target]);
  await audit(db, actor, previous ? "member.updated" : "member.added", target, { before: previous, after: result.rows[0] });
  return result.rows[0];
}

async function saveWorkspace(db, actor, body) {
  isAdmin(actor);
  fields(body, ["name", "description", "timezone", "weekStartsOn", "logoUrl", "version"]);
  const previous = (await db.query("SELECT * FROM tm_workspace WHERE id=$1", [actor.workspace_id])).rows[0];
  version(body, previous);
  const timezone = text(body.timezone ?? previous.timezone, 100);
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); } catch { fail(400, "Invalid timezone."); }
  const logoUrl=body.logoUrl===undefined?previous.logo_url:body.logoUrl===null||body.logoUrl===""?null:text(body.logoUrl,2048);
  if(logoUrl && logoUrl!=="/brand/coliconstruct-logo.png") {
    let url; try { url=new URL(logoUrl); } catch { fail(400,"Use an HTTPS image URL for the company logo."); }
    if(url.protocol!=="https:"||url.username||url.password) fail(400,"Use an HTTPS image URL for the company logo.");
  }
  const next = (await db.query("UPDATE tm_workspace SET name=$2,description=$3,timezone=$4,week_starts_on=$5,logo_url=$6,version=version+1 WHERE id=$1 RETURNING *", [actor.workspace_id, text(body.name ?? previous.name, 120), text(body.description ?? previous.description, 5000, false), timezone, enumValue(body.weekStartsOn ?? previous.week_starts_on, ["Sunday", "Monday"]),logoUrl])).rows[0];
  await audit(db, actor, "workspace.updated", actor.workspace_id, { before: previous, after: next });
  return next;
}

function validateSubtasks(value) {
  if (!Array.isArray(value) || value.length > 50) fail(400, "A task can have up to 50 subtasks.");
  const seen = new Set();
  return value.map(item => {
    fields(item, ["id", "title", "done"]);
    const id = text(item.id, 80);
    if (!/^[a-z0-9-]+$/i.test(id)) fail(400, "Invalid subtask ID.");
    if (seen.has(id) || typeof item.done !== "boolean") fail(400, "Invalid subtask.");
    seen.add(id);
    return { id, title: text(item.title, 200), done: item.done };
  });
}

async function moveProjectTask(db, actor, id, body) {
  isAdmin(actor);
  fields(body, ["moveTask"]);
  fields(body.moveTask, ["from","to","id","target","version","targetVersion","count"]);
  const {from,to,id:source,target,version,targetVersion,count} = body.moveTask;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) fail(400,"Choose a different position.");
  const args = [actor.workspace_id,uuid(id)];
  const project = (await db.query("SELECT id FROM tm_project WHERE workspace_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE",args)).rows[0];
  if (!project) fail(404,"Active project not found.");
  const query = "SELECT *,due_date::text AS due_date,all_day_date::text AS all_day_date FROM tm_task WHERE workspace_id=$1 AND project_id=$2 AND archived_at IS NULL";
  const rows = (await db.query(query+" FOR UPDATE",args)).rows;
  const sorted = sortProjectTasks(rows,projectWbsNumbers(rows));
  if (rows.length!==count || !sorted[from] || !sorted[to] || sorted[from].id!==source || sorted[to].id!==target ||
      sorted[from].version!==version || sorted[to].version!==targetVersion)
    fail(409,"Project tasks changed. Refresh the project and move the task again.");
  if (rows.length>9999) fail(400,"This project exceeds the WBS numbering limit.");
  const changes = moveProjectRow(sorted,from,to).map((row,i)=>({id:row.id,previous:row.wbs,wbs:String(i+1)}))
    .filter(change=>change.previous!==change.wbs);
  // Release unique WBS values within this transaction before assigning the new positions.
  await db.query("UPDATE tm_task SET wbs='' WHERE workspace_id=$1 AND project_id=$2 AND id=ANY($3::uuid[])",[...args,changes.map(c=>c.id)]);
  await db.query(`WITH changed AS (
    UPDATE tm_task t SET wbs=c.wbs,version=t.version+1,updated_at=now()
    FROM jsonb_to_recordset($3::jsonb) AS c(id uuid,previous text,wbs text)
    JOIN tm_task prior ON prior.id=c.id
    WHERE t.workspace_id=$1 AND t.project_id=$2 AND t.id=c.id AND prior.workspace_id=t.workspace_id
    RETURNING t.id, to_jsonb(t) AS after_value,to_jsonb(prior) || jsonb_build_object('wbs',c.previous) AS before_value
  )
  INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at)
  SELECT $1,id,$4,'task.updated',
    before_value,
    after_value,clock_timestamp() FROM changed`,[...args,JSON.stringify(changes),actor.user_id]);
  return (await db.query(query,args)).rows;
}

async function seriesRows(db, workspace, id) {
  return (await db.query(`SELECT t.id,t.version,t.series_position,t.title,
    COALESCE(t.all_day_date,(t.scheduled_start AT TIME ZONE w.timezone)::date)::text AS day
    FROM tm_task anchor JOIN tm_task t ON t.workspace_id=anchor.workspace_id AND t.series_id=anchor.series_id
    JOIN tm_workspace w ON w.id=t.workspace_id
    WHERE anchor.workspace_id=$1 AND anchor.id=$2 AND t.series_position>=anchor.series_position
      AND t.archived_at IS NULL AND t.status<>'Done' ORDER BY t.series_position`,[workspace,id])).rows;
}

export async function readSeries(pool,workspace,userId,id) {
  return transaction(pool,async db=>{
    isAdmin(await membership(db,workspace,userId));
    const rows=await seriesRows(db,workspace,uuid(id));
    if(rows[0]?.id!==id) fail(404,"This task is not in an open series.");
    return rows;
  });
}

async function saveSeries(db,actor,old,body) {
  isAdmin(actor);
  const {seriesVersions, ...edit}=body;
  const rows=await seriesRows(db,actor.workspace_id,old.id);
  if(!Array.isArray(seriesVersions) || rows.length!==seriesVersions.length || rows[0]?.id!==old.id ||
    rows.some((row,i)=>row.id!==seriesVersions[i]?.id || row.version!==seriesVersions[i]?.version))
    fail(409,"This series changed. Reload the task before saving.");
  if(body.archived!==undefined) fail(400,"Archive a single occurrence at a time.");
  const schedule=body.allDayDate!==undefined || body.scheduledStart!==undefined || body.scheduledEnd!==undefined;
  if(schedule && (!rows[0].day || (!body.allDayDate && !body.scheduledStart)))
    fail(400,"Keep a start date when rescheduling a series.");
  if(schedule || body.dispatch!==undefined)
    await db.query("DELETE FROM tm_booking WHERE workspace_id=$1 AND task_id=ANY($2::uuid[])",[actor.workspace_id,rows.map(r=>r.id)]);
  const first=await saveTask(db,actor,old.id,edit);
  const shared={};
  for(const [field,column] of Object.entries({title:"title",description:"description",descriptionDoc:"description_doc",priority:"priority",color:"color",projectId:"project_id",assigneeId:"assignee_id"}))
    if(JSON.stringify(old[column])!==JSON.stringify(first[column])) shared[field]=first[column];
  if(body.dispatch!==undefined) shared.dispatch=first.dispatch;
  const occurrences=[];
  for(const row of rows.slice(1)) {
    const patch={...shared};
    if(schedule || body.endDate!==undefined || body.dueDate!==undefined) {
      if(!row.day || !rows[0].day) fail(400,"Set dates on unscheduled occurrences before moving this series.");
      // Shift local calendar days, preserving the spacing of monthly and weekly jobs across DST.
      const shifted=(await db.query(`SELECT
        (($4::timestamptz AT TIME ZONE timezone + step) AT TIME ZONE timezone) AS start_at,
        (($5::timestamptz AT TIME ZONE timezone + step) AT TIME ZONE timezone) AS end_at,
        ($6::date+step)::date::text AS day,($7::date+step)::date::text AS due
        FROM tm_workspace CROSS JOIN (SELECT make_interval(days=>($2::date-$3::date)) AS step) s WHERE id=$1`,
        [actor.workspace_id,row.day,rows[0].day,first.scheduled_start,first.scheduled_end,first.all_day_date,first.due_date])).rows[0];
      if(schedule) Object.assign(patch,{scheduledStart:shifted.start_at?.toISOString() ?? null,scheduledEnd:shifted.end_at?.toISOString() ?? null,allDayDate:shifted.day});
      if(body.endDate!==undefined || body.dueDate!==undefined) patch.dueDate=shifted.due;
    }
    if(!Object.keys(patch).length) continue;
    try {
      occurrences.push(await saveTask(db,actor,row.id,{...patch,version:row.version}));
    } catch(error) {
      if(error instanceof WorkspaceError) fail(error.status,"Occurrence "+row.series_position+" ("+row.day+"): "+error.message);
      throw error;
    }
  }
  return {...first,occurrences};
}

async function saveTask(db, actor, id, body, series) {
  fields(body, ["title", "description", "descriptionDoc", "color", "projectId", "assigneeId", "status", "priority", "dueDate", "endDate", "scheduledStart", "scheduledEnd", "allDayDate", "archived", "subtasks", "version", "phase", "wbs", "dispatch", "repeat", "seriesVersions"]);
  if (body.dispatch !== undefined || body.repeat !== undefined) isAdmin(actor);
  if (body.repeat !== undefined && id) fail(400, "Repeat is only available when creating tasks.");
  const old = id ? (await db.query("SELECT *,due_date::text AS due_date,all_day_date::text AS all_day_date FROM tm_task WHERE workspace_id=$1 AND id=$2 FOR UPDATE", [actor.workspace_id, uuid(id)])).rows[0] : null;
  if (id && (!old || (actor.role !== "Admin" && old.assignee_id !== actor.user_id))) fail(404, "Task not found.");
  if (old) version(body, old);
  if (body.seriesVersions !== undefined) {
    if (!old?.series_id) fail(400,"Select a repeatable task.");
    return saveSeries(db,actor,old,body);
  }
  if (actor.role !== "Admin" && !old) {
    if (body.archived !== undefined || (body.status !== undefined && body.status !== "To do") || (body.assigneeId !== undefined && body.assigneeId !== actor.user_id)) fail(403, "Members can create tasks assigned to themselves only.");
  }
  if (actor.role !== "Admin" && old) {
    if (Object.keys(body).some(key => !["status", "subtasks", "version"].includes(key))) fail(403, "Members can update progress on their assigned tasks.");
    if (old.archived_at) fail(409, "This task is archived.");
  }
  const subtasks = body.subtasks === undefined ? old?.subtasks ?? [] : validateSubtasks(body.subtasks);
  if (actor.role !== "Admin" && old && (subtasks.length !== old.subtasks.length || subtasks.some((item, index) => item.id !== old.subtasks[index].id || item.title !== old.subtasks[index].title))) fail(403, "Members can check off existing subtasks only.");
  if(old && Object.keys(body).every(key=>["status","subtasks","version"].includes(key))) {
    const status=checklistStatus(enumValue(body.status ?? old.status,["To do","In progress","Done","On Hold"]),subtasks);
    const completed=status === "Done" ? old.completed_at ?? new Date() : null;
    const next=(await db.query("UPDATE tm_task SET status=$3,subtasks=$4,completed_at=$5,version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *,due_date::text AS due_date,all_day_date::text AS all_day_date",[actor.workspace_id,old.id,status,JSON.stringify(subtasks),completed])).rows[0];
    await db.query("INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at) VALUES ($1,$2,$3,'task.updated',$4,$5,clock_timestamp())",[actor.workspace_id,next.id,actor.user_id,JSON.stringify(old),JSON.stringify(next)]);
    return next;
  }
  const projectId = body.projectId === undefined ? old?.project_id ?? null : body.projectId === null ? null : uuid(body.projectId);
  const assigneeId = actor.role !== "Admin" && !old ? actor.user_id : body.assigneeId === undefined ? old?.assignee_id ?? null : body.assigneeId === null ? null : text(body.assigneeId, 256);
  let taskProject=null;
  if (projectId) {
    const project = (await db.query("SELECT * FROM tm_project WHERE workspace_id=$1 AND id=$2", [actor.workspace_id, projectId])).rows[0];
    if (!project || ((!old || projectId !== old.project_id) && project.archived_at)) fail(400, "Choose an active project in this workspace.");
    taskProject=project;
  }
  if(actor.role!=="Admin" && (body.phase || body.wbs)) fail(403,"Only administrators can edit phase and WBS.");
  const sameProject = old && projectId === old.project_id;
  const phase=body.phase===undefined ? (sameProject ? old.phase : "") : text(body.phase,80,false);
  let wbs=body.wbs===undefined ? (sameProject ? old.wbs : "") : text(body.wbs,60,false);
  if (projectId && !sameProject && !wbs) {
    const existing=(await db.query("SELECT id,wbs FROM tm_task WHERE workspace_id=$1 AND project_id=$2 AND archived_at IS NULL",[actor.workspace_id,projectId])).rows;
    wbs=nextProjectWbs(existing);
    if (Number(wbs)>9999) fail(400,"Reorder the project tasks to free up WBS numbers.");
  }
  if(wbs && !/^[0-9]{1,4}(\.[0-9]{1,4}){0,7}$/.test(wbs)) fail(400,"Use a WBS such as 1, 1.1 or 1.2.3.");
  if((phase || wbs) && !taskProject && (!old || projectId!==old.project_id || phase!==old.phase || wbs!==old.wbs)) fail(400,"Choose a project before setting phase or WBS.");
  if(wbs && (await db.query("SELECT id FROM tm_task WHERE workspace_id=$1 AND project_id=$2 AND wbs=$3 AND archived_at IS NULL AND id<>$4",[actor.workspace_id,projectId,wbs,id ?? '00000000-0000-0000-0000-000000000000'])).rowCount) fail(409,"This WBS is already used in the project. Choose a different number.");
  if (assigneeId) {
    const assignee = (await db.query("SELECT * FROM tm_membership WHERE workspace_id=$1 AND user_id=$2", [actor.workspace_id, assigneeId])).rows[0];
    if (!assignee || ((!old || assigneeId !== old.assignee_id) && !assignee.active)) fail(400, "Choose an active workspace member.");
  }
  const dateValue = (key, column, parser) => body[key] === undefined ? old?.[column] ?? null : parser(body[key]);
  if (body.endDate !== undefined && body.dueDate !== undefined) fail(400, "Use one end date.");
  const due = body.endDate === undefined ? dateValue("dueDate", "due_date", nullableDate) : nullableDate(body.endDate);
  const start = dateValue("scheduledStart", "scheduled_start", instant);
  const end = dateValue("scheduledEnd", "scheduled_end", instant);
  const allDay = dateValue("allDayDate", "all_day_date", nullableDate);
  if (Boolean(start) !== Boolean(end) || (start && new Date(end) <= new Date(start)) || (allDay && start)) fail(400, "Choose an all-day date or a valid start/end interval.");
  if (body.endDate !== undefined) {
    if (allDay && due && due < allDay) fail(400, "End date must be on or after start date.");
    if (end) {
      const timezone = (await db.query("SELECT timezone FROM tm_workspace WHERE id=$1", [actor.workspace_id])).rows[0].timezone;
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(end)).map(part => [part.type, part.value]));
      if (due !== `${parts.year}-${parts.month}-${parts.day}`) fail(400, "End date must match the end time's date.");
    }
  }
  if (body.archived !== undefined && typeof body.archived !== "boolean") fail(400, "Invalid archive flag.");
  const status = checklistStatus(enumValue(body.status ?? old?.status ?? "To do", ["To do", "In progress", "Done", "On Hold"]),subtasks);
  const completed = status === "Done" ? old?.completed_at ?? new Date() : null;
  const archived = body.archived === undefined ? old?.archived_at ?? null : body.archived ? old?.archived_at ?? new Date() : null;
  let descriptionDoc = body.descriptionDoc === undefined ? old?.description_doc ?? null : body.descriptionDoc;
  if (descriptionDoc !== null) { try { descriptionDoc = validateRichDocument(descriptionDoc); } catch (error) { fail(400, error.message); } }
  if (body.descriptionDoc === undefined && body.description !== undefined && body.description !== old?.description) descriptionDoc = null;
  const description = descriptionDoc ? richTextPlainText(descriptionDoc) : text(body.description ?? old?.description ?? "", 20000, false);
  const color = body.color ?? old?.color ?? "blue";
  if (!isTaskColor(color)) throw new WorkspaceError(400,"Choose a preset or a valid six-digit hex color.");
  const values = [actor.workspace_id, id ?? randomUUID(), projectId, assigneeId, text(body.title ?? old?.title, 240), description, status, enumValue(body.priority ?? old?.priority ?? "Low", ["High", "Medium", "Low"]), due, start, end, allDay, completed, archived, JSON.stringify(subtasks), color, descriptionDoc ? JSON.stringify(descriptionDoc) : null,phase,wbs];
  const next = old
    ? (await db.query("UPDATE tm_task SET project_id=$3,assignee_id=$4,title=$5,description=$6,status=$7,priority=$8,due_date=$9,scheduled_start=$10,scheduled_end=$11,all_day_date=$12,completed_at=$13,archived_at=$14,subtasks=$15,color=$16,description_doc=$17,phase=$18,wbs=$19,version=version+1,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING *,due_date::text AS due_date,all_day_date::text AS all_day_date", values)).rows[0]
    : (await db.query("INSERT INTO tm_task(workspace_id,id,project_id,assignee_id,title,description,status,priority,due_date,scheduled_start,scheduled_end,all_day_date,completed_at,archived_at,subtasks,color,description_doc,phase,wbs,created_by,series_id,series_position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *,due_date::text AS due_date,all_day_date::text AS all_day_date", [...values, actor.user_id, series?.id ?? (body.repeat ? randomUUID() : null),series?.position ?? (body.repeat ? 1 : null)])).rows[0];
  if (body.dispatch !== undefined || (old?.dispatch && (body.scheduledStart !== undefined || body.scheduledEnd !== undefined || body.archived !== undefined))) {
    await syncDispatch(db,next,body.dispatch === undefined ? old.dispatch : body.dispatch);
  }
  await db.query("INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at) VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp())", [actor.workspace_id, next.id, actor.user_id, old ? "task.updated" : "task.created", old ? JSON.stringify(old) : null, JSON.stringify(next)]);
  await emitTaskNotifications(db, actor, old, next);
  if (body.repeat !== undefined) return repeatTask(db,actor,body,next,saveTask);
  return next;
}


export async function readTask(pool, workspaceId, userId, id) {
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId);
    const task = (await db.query("SELECT *,due_date::text AS due_date,all_day_date::text AS all_day_date FROM tm_task WHERE workspace_id=$1 AND id=$2 AND archived_at IS NULL AND ($3='Admin' OR assignee_id=$4)", [workspaceId,uuid(id),actor.role,userId])).rows[0];
    if (!task) fail(404,"Task not found.");
    return task;
  });
}
