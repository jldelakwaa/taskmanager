import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createDatabasePool } from "../lib/database.mjs";
import { migrateWorkspace } from "./migrate-workspace.mjs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (existsSync(".env")) process.loadEnvFile(".env");
const pool = createDatabasePool(1);
const tables = [
  "tm_workspace",
  "tm_membership",
  "tm_project",
  "tm_task",
  "tm_activity",
  "tm_audit",
  "tm_join_request",
  "tm_invitation",
  "tm_platform_admin",
  "tm_platform_audit",
];
async function snapshot() {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = {};
    for (const table of tables)
      result[table] = (
        await db.query(
          `SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS rows FROM ${table} t`,
        )
      ).rows[0].rows;
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
try {
  const pending = await migrateWorkspace(pool);
  assert.ok(
    pending.every((name) => name === "004_company_roles.sql"),
    "Apply earlier migrations before upgrading company roles.",
  );
  const legacy = (
    await pool.query(
      "SELECT (SELECT count(*) FROM tm_membership WHERE role='Manager') + (SELECT count(*) FROM tm_invitation WHERE role='Manager') AS count",
    )
  ).rows[0].count;
  assert.equal(
    Number(legacy),
    0,
    "Review and convert legacy Manager entries first.",
  );
  console.log(
    JSON.stringify({
      pending,
      legacyManagerEntries: Number(legacy),
      mode: process.argv.includes("--apply") ? "apply" : "preview",
    }),
  );
  if (process.argv.includes("--apply") && pending.length) {
    const before = await snapshot();
    mkdirSync(".artifacts", { recursive: true });
    const backup = `.artifacts/company-roles-before-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    writeFileSync(backup, JSON.stringify(before, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    await migrateWorkspace(pool, true);
    assert.deepEqual(
      await snapshot(),
      before,
      "Business and access records changed; inspect the saved backup.",
    );
    console.log(
      "Company role constraints applied. All ten business/access tables are unchanged; backup saved locally.",
    );
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Company role upgrade failed.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
