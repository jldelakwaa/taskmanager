import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createDatabasePool } from "../lib/database.mjs";
import { migrateWorkspace } from "./migrate-workspace.mjs";

// Explicit, reviewed migration only. Never runs during startup or builds.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (existsSync(".env")) process.loadEnvFile(".env");
const pool = createDatabasePool(1),
  workspaceId = process.env.WORKSPACE_ID || "coliconstruct";
const tables = [
  "tm_workspace",
  "tm_membership",
  "tm_project",
  "tm_task",
  "tm_activity",
  "tm_audit",
];
async function snapshot() {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = {};
    for (const table of tables) {
      // Compare the existing workspace fields; the migration adds branding/ownership.
      const source =
        table === "tm_workspace"
          ? "(SELECT id,name,description,timezone,week_starts_on,version,created_at FROM tm_workspace)"
          : "tm_" + table.slice(3);
      result[table] = (
        await db.query(
          `SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb) AS rows FROM ${source} t`,
        )
      ).rows[0].rows;
    }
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
  if (pending.some((name) => name !== "003_companies.sql"))
    throw new Error("Apply the earlier reviewed migrations first.");
  const admins = (
    await pool.query(
      `SELECT m.user_id FROM tm_membership m JOIN "user" u ON u.id=m.user_id
    WHERE m.workspace_id=$1 AND m.active AND m.role='Admin' AND ($2='' OR lower(u.email)=$2) ORDER BY m.created_at,m.user_id`,
      [workspaceId, process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase() || ""],
    )
  ).rows;
  if (admins.length !== 1)
    throw new Error(
      "Select exactly one existing company administrator through ADMIN_SEED_EMAIL before granting platform access.",
    );
  const before = await snapshot();
  mkdirSync(".artifacts", { recursive: true });
  const backupPath = `.artifacts/companies-before-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(
    backupPath,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        workspaceId,
        pending,
        records: before,
      },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    JSON.stringify(
      {
        mode: process.argv.includes("--apply") ? "apply" : "preview",
        pending,
        backupPath,
        recordCounts: Object.fromEntries(
          Object.entries(before).map(([table, rows]) => [table, rows.length]),
        ),
        platformAdministrator: "existing selected company administrator",
      },
      null,
      2,
    ),
  );
  if (process.argv.includes("--apply")) {
    await migrateWorkspace(pool, true);
    const after = await snapshot();
    assert.deepEqual(
      after,
      before,
      "Existing business records changed during the upgrade. Inspect concurrent edits before proceeding; never restore automatically.",
    );
    await pool.query(
      "INSERT INTO tm_platform_admin(user_id) VALUES ($1) ON CONFLICT DO NOTHING",
      [admins[0].user_id],
    );
    const digest = createHash("sha256")
      .update(JSON.stringify(after))
      .digest("hex");
    console.log(
      JSON.stringify(
        {
          applied: true,
          businessRecordsPreserved: true,
          businessDigest: digest,
          platformAdministratorGranted: true,
        },
        null,
        2,
      ),
    );
  } else
    console.log(
      "Preview only. Add --apply after reviewing the backup and pending migration.",
    );
} catch (error) {
  console.error(
    `Company upgrade stopped (${error.code || error.name}): ${error instanceof assert.AssertionError ? "Business preservation check failed; inspect the backup and concurrent edits." : error.message}`,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
