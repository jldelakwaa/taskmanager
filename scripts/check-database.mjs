import { existsSync } from "node:fs";
import { createDatabasePool } from "../lib/database.mjs";

// Read-only health checks. Never create accounts, seed records, or apply migrations.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (existsSync(".env")) process.loadEnvFile(".env");
const pool = createDatabasePool(2);
const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), detail });
}
try {
  if (!process.env.DATABASE_URL) throw new Error("Database configuration missing.");
  const clients = [];
  try {
    clients.push(await pool.connect());
    clients.push(await pool.connect());
    const connections = await Promise.all(clients.map(async client => {
      await client.query("BEGIN READ ONLY");
      await client.query("SET LOCAL statement_timeout = '15s'");
      return (await client.query("SELECT pg_backend_pid() AS pid, current_setting('transaction_read_only') AS read_only")).rows[0];
    }));
    check("Independent PostgreSQL connections", connections[0].pid !== connections[1].pid);
    check("Read-only audit", connections.every(row => row.read_only === "on"));
    check("Verified TLS", clients.every(client => client.connection.stream.encrypted && client.connection.stream.authorized));
    const db = clients[0];
    const expected = ["user", "session", "account", "verification", "rateLimit", "tm_workspace", "tm_membership", "tm_project", "tm_task", "tm_activity", "tm_audit", "tm_migration", "tm_join_request", "tm_invitation", "tm_platform_admin", "tm_platform_audit", "tm_password_setup", "tm_user_profile"];
    const tables = (await db.query(`SELECT c.relname, c.relrowsecurity, pg_get_userbyid(c.relowner) AS owner
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname=ANY($1::text[])`, [expected])).rows;
    check("Required tables", expected.every(name => tables.some(row => row.relname === name)), `${tables.length}/${expected.length}`);
    check("Row-level security", tables.length === expected.length && tables.every(row => row.relrowsecurity));
    const policies = (await db.query("SELECT tablename FROM pg_policies WHERE schemaname='public' AND tablename=ANY($1::text[])", [expected])).rows;
    check("No direct browser access policies", policies.length === 0);
    const browserRoles = (await db.query(`SELECT r.rolname, r.rolsuper, r.rolbypassrls,
      EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname=ANY($1::text[]) AND pg_has_role(r.oid,c.relowner,'MEMBER')) AS inherits_owner
      FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')`, [expected])).rows;
    check("Browser roles cannot bypass RLS", browserRoles.length === 2 && browserRoles.every(role => !role.rolsuper && !role.rolbypassrls && !role.inherits_owner));
    const invalid = (await db.query(`SELECT count(*)::int AS count FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
      WHERE n.nspname='public' AND NOT c.convalidated`)).rows[0].count;
    check("Validated constraints", invalid === 0, `${invalid} unvalidated`);
    const indexes = (await db.query(`SELECT count(*)::int AS count FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND (NOT i.indisvalid OR NOT i.indisready)`)).rows[0].count;
    check("Valid indexes", indexes === 0, `${indexes} invalid`);
    const invalidOwners=(await db.query(`SELECT count(*)::int AS count FROM tm_workspace w
      WHERE w.owner_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM tm_membership m WHERE m.workspace_id=w.id AND m.user_id=w.owner_user_id AND m.role='Admin' AND m.active)`)).rows[0].count;
    check("Company owners have active administrator membership",invalidOwners===0,`${invalidOwners} invalid`);
    const adminCounts=(await db.query(`SELECT
      (SELECT count(*)::int FROM tm_platform_admin) AS platform_admins,
      (SELECT count(*)::int FROM tm_workspace w WHERE (SELECT count(*) FROM tm_membership m WHERE m.workspace_id=w.id AND m.role='Admin' AND m.removed_at IS NULL)<>1) AS invalid_companies`)).rows[0];
    check("Exactly one Platform Admin",adminCounts.platform_admins===1);
    check("Exactly one Company Admin per company",adminCounts.invalid_companies===0);
    const workspaceId = process.env.WORKSPACE_ID || "coliconstruct";
    const summary = (await db.query(`SELECT
      (SELECT count(*)::int FROM tm_workspace WHERE id=$1) AS workspaces,
      (SELECT count(*)::int FROM tm_membership WHERE workspace_id=$1 AND active AND role='Admin') AS admins,
      (SELECT count(*)::int FROM tm_membership WHERE workspace_id=$1 AND active) AS active_members,
      (SELECT count(*)::int FROM tm_project WHERE workspace_id=$1) AS projects,
      (SELECT count(*)::int FROM tm_task WHERE workspace_id=$1 AND archived_at IS NULL) AS active_tasks,
      (SELECT count(*)::int FROM tm_task t LEFT JOIN tm_project p ON p.workspace_id=t.workspace_id AND p.id=t.project_id
        LEFT JOIN tm_membership m ON m.workspace_id=t.workspace_id AND m.user_id=t.assignee_id
        WHERE t.workspace_id=$1 AND ((t.project_id IS NOT NULL AND p.id IS NULL) OR (t.assignee_id IS NOT NULL AND m.user_id IS NULL)
          OR ((t.status='Done') <> (t.completed_at IS NOT NULL))
          OR ((t.scheduled_start IS NULL) <> (t.scheduled_end IS NULL)) OR t.scheduled_end<=t.scheduled_start)) AS invalid_tasks`, [workspaceId])).rows[0];
    check("Configured workspace", summary.workspaces === 1);
    check("Active administrator", summary.admins > 0);
    check("Task integrity", summary.invalid_tasks === 0, `${summary.invalid_tasks} invalid`);
    console.log(JSON.stringify({ checks, summary }, null, 2));
  } finally {
    await Promise.allSettled(clients.map(async client => { try { await client.query("ROLLBACK"); } finally { client.release(); } }));
  }
  if (checks.some(item => !item.ok)) process.exitCode = 1;
} catch (error) {
  console.error(`Database health check failed (${error.code || error.name}). No changes applied.`);
  process.exitCode = 1;
} finally { await pool.end(); }
