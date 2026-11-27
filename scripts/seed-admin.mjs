import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bootstrapWorkspace } from "../lib/workspace-store.mjs";

export async function seedAdmin({ pool, auth, email, name, password, allowExisting = false }) {
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("Set ADMIN_SEED_EMAIL to a valid email address.");
  }
  const findUser = async () => (await pool.query(
    'SELECT id FROM "user" WHERE lower(email) = $1', [normalizedEmail],
  )).rows[0];
  const existing = await findUser();
  if (existing) {
    if (!allowExisting) throw new Error("This account already exists. Use --existing-user to initialize workspace membership without changing its password.");
    return { id: existing.id, created: false };
  }
  if (allowExisting) throw new Error("No existing account matches ADMIN_SEED_EMAIL. Omit --existing-user to create one.");
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    throw new Error("ADMIN_SEED_PASSWORD must contain 12-128 characters.");
  }
  const result = await auth.api.signUpEmail({ body: {
    email: normalizedEmail, name: name?.trim() || "Workspace Administrator", password,
  } });
  const saved = await findUser();
  // Better Auth can return synthetic users on duplicate signup. Never promote one.
  if (!saved || saved.id !== result.user.id) throw new Error("Account creation could not be confirmed. No admin access was granted.");
  return { id: saved.id, created: true };
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("Run workspace migrations, set ADMIN_SEED_EMAIL in .env, then run pnpm auth:seed-admin. Optional: ADMIN_SEED_NAME, ADMIN_SEED_PASSWORD. Use --existing-user for an existing account. Existing membership roles and passwords are preserved.");
    return;
  }
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (existsSync(".env")) process.loadEnvFile(".env");
  for (const key of ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "ADMIN_SEED_EMAIL"]) {
    if (!process.env[key]?.trim()) throw new Error(`Set ${key} in .env before seeding.`);
  }
  const { betterAuth } = await import("better-auth");
  const { authOptions, pool } = await import("../lib/auth-options.mjs");
  try {
    if (!(await pool.query("SELECT to_regclass('tm_membership') AS name")).rows[0].name) {
      throw new Error("Set up workspace tables with pnpm workspace:migrate before seeding.");
    }
    const allowExisting = process.argv.includes("--existing-user");
    const generated = !allowExisting && !process.env.ADMIN_SEED_PASSWORD;
    const password = process.env.ADMIN_SEED_PASSWORD || randomBytes(24).toString("base64url");
    let credentialFile;
    if (generated) {
      mkdirSync(".artifacts", { recursive: true });
      credentialFile = resolve(".artifacts", `admin-credentials-${randomBytes(6).toString("hex")}.txt`);
      // Save before the database write so a failed filesystem write cannot lose a new password.
      writeFileSync(credentialFile, `Email: ${process.env.ADMIN_SEED_EMAIL.trim().toLowerCase()}\nPassword: ${password}\n`, { flag: "wx", mode: 0o600 });
    }
    const auth = betterAuth({ ...authOptions,
      emailAndPassword: { ...authOptions.emailAndPassword, autoSignIn: false },
      logger: { disabled: true },
    });
    const result = await seedAdmin({ pool, auth, email: process.env.ADMIN_SEED_EMAIL,
      name: process.env.ADMIN_SEED_NAME, password, allowExisting });
    await bootstrapWorkspace(pool, result.id, process.env.WORKSPACE_ID || "coliconstruct");
    console.log(result.created ? "Admin account created." : "Existing account preserved; password unchanged.");
    console.log("Workspace membership initialized. Existing roles and active state were preserved.");
    if (credentialFile) console.log(`Generated credentials saved privately to ${credentialFile}`);
    console.log(`Administrator auth user ID: ${result.id}. Database membership controls admin access; ADMIN_USER_IDS is no longer used.`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // Avoid logging driver errors, connection strings, request bodies, or credentials.
    const safe = /^(Set |This account |No existing |ADMIN_SEED_PASSWORD |Account creation )/.test(error.message);
    console.error(safe ? error.message : "Admin seed failed. Check the database connection, auth migrations, and local file permissions. Existing passwords were not reset.");
    process.exitCode = 1;
  });
}
