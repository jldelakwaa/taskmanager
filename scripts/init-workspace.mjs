import { existsSync } from "node:fs";
import { bootstrapWorkspace } from "../lib/workspace-store.mjs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (existsSync(".env")) process.loadEnvFile(".env");

const { createDatabasePool } = await import("../lib/database.mjs");
const pool = createDatabasePool(1);
try {
  if (!process.env.DATABASE_URL || !process.env.WORKSPACE_ADMIN_USER_ID) {
    console.error("Set DATABASE_URL and WORKSPACE_ADMIN_USER_ID to an existing Better Auth user ID. This command does not create accounts.");
    process.exitCode = 1;
  } else {
    const result = await bootstrapWorkspace(pool, process.env.WORKSPACE_ADMIN_USER_ID, process.env.WORKSPACE_ID || "coliconstruct");
    console.log(result.created ? "Empty workspace initialized with its first administrator." : "Workspace membership already exists; its role and active state were preserved.");
  }
} catch {
  console.error("Workspace initialization failed. Check the user ID, connection, and workspace migrations.");
  process.exitCode = 1;
} finally { await pool.end(); }
