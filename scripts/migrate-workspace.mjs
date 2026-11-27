import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function migrateWorkspace(pool, apply = false) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(728419021)");
    const exists = (await client.query("SELECT to_regclass('tm_migration') AS name")).rows[0].name;
    const applied = exists ? (await client.query("SELECT name, checksum FROM tm_migration")).rows : [];
    const pending = [];
    for (const name of readdirSync(new URL('../db/migrations/', import.meta.url)).filter(name => /^\d+_.+\.sql$/.test(name)).sort()) {
      const sql = readFileSync(new URL(`../db/migrations/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const prior = applied.find(row => row.name === name);
      if (prior && prior.checksum !== checksum) throw new Error(`Applied migration changed: ${name}. Add a new migration instead.`);
      if (!prior) pending.push({ name, sql, checksum });
    }
    if (apply) {
      await client.query("CREATE TABLE IF NOT EXISTS tm_migration (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
      for (const migration of pending) {
        await client.query(migration.sql);
        await client.query("INSERT INTO tm_migration(name, checksum) VALUES ($1,$2)", [migration.name, migration.checksum]);
      }
      await client.query("COMMIT");
    } else await client.query("ROLLBACK");
    return pending.map(migration => migration.name);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { createDatabasePool } = await import("../lib/database.mjs");
  const pool = createDatabasePool(1);
  try {
    if (!process.env.DATABASE_URL) throw new Error("Database configuration missing.");
    const apply = process.argv.includes("--apply");
    const names = await migrateWorkspace(pool, apply);
    console.log(`${names.length} workspace migration(s) ${apply ? 'applied' : 'pending'}: ${names.join(', ') || 'none'}.`);
    if (!apply) console.log("Preview only. Run pnpm workspace:migrate to apply. Auth tables must exist first.");
  } catch {
    console.error("Workspace migration failed. Check configuration, auth tables, permissions, and migration checksums.");
    process.exitCode = 1;
  } finally { await pool.end(); }
}
