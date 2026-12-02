import { existsSync } from "node:fs";
import { createDatabasePool } from "../lib/database.mjs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
if (existsSync(".env")) process.loadEnvFile(".env");
const email = process.argv
  .find((value) => value.startsWith("--email="))
  ?.slice(8)
  .trim()
  .toLowerCase();
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  throw new Error(
    "Specify the registered platform owner's --email=address. Defaults never grant platform access.",
  );
const pool = createDatabasePool(1);
try {
  const user = (
    await pool.query('SELECT id FROM "user" WHERE lower(email)=$1', [email])
  ).rows[0];
  if (!user)
    throw new Error("Register the intended platform administrator first.");
  if (process.argv.includes("--apply")) {
    await pool.query(
      "INSERT INTO tm_platform_admin(user_id) VALUES ($1) ON CONFLICT DO NOTHING",
      [user.id],
    );
    console.log(
      "Platform administrator grant applied. Company memberships and passwords were preserved.",
    );
  } else
    console.log(
      "Preview: the specified existing account would receive platform administration. Add --apply to grant. No changes made.",
    );
} catch {
  console.error(
    "Platform administrator grant failed. Check the registered email, schema and database configuration.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
