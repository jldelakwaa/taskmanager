import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bootstrapWorkspace, transaction, WorkspaceError } from "../lib/workspace-store.mjs";

export async function seedAdmin({ pool, auth, email, name, password, allowExisting = false, seedPrefix = "ADMIN" }) {
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error(`Set ${seedPrefix}_SEED_EMAIL to a valid email address.`);
  }
  const findUser = async () => (await pool.query(
    'SELECT id FROM "user" WHERE lower(email) = $1', [normalizedEmail],
  )).rows[0];
  const existing = await findUser();
  if (existing) {
    if (!allowExisting) throw new Error("This account already exists. Use --existing-user to initialize workspace membership without changing its password.");
    return { id: existing.id, created: false };
  }
  if (allowExisting) throw new Error(`No existing account matches ${seedPrefix}_SEED_EMAIL. Omit --existing-user to create one.`);
  if (typeof password !== "string" || password.length < 12 || password.length > 128) {
    throw new Error(`${seedPrefix}_SEED_PASSWORD must contain 12-128 characters.`);
  }
  const result = await auth.api.signUpEmail({ body: {
    email: normalizedEmail, name: name?.trim() || (seedPrefix === "ADMINPLATFORM" ? "Platform Administrator" : "Company Administrator"), password,
  } });
  const saved = await findUser();
  // Better Auth can return synthetic users on duplicate signup. Never promote one.
  if (!saved || saved.id !== result.user.id) throw new Error("Account creation could not be confirmed. No admin access was granted.");
  return { id: saved.id, created: true };
}

export async function initializeSeedAccess({ pool, id, kind, workspaceId = "coliconstruct" }) {
  if (kind === "platform") {
    await transaction(pool,async db=>{
      await db.query("SELECT pg_advisory_xact_lock(728419023)");
      const current=(await db.query("SELECT user_id FROM tm_platform_admin LIMIT 1")).rows[0];
      if(current&&current.user_id!==id)throw new WorkspaceError(409,"The Platform Admin is already configured. Use that account.");
      if((await db.query("SELECT 1 FROM tm_membership WHERE user_id=$1 AND active",[id])).rowCount)
        throw new WorkspaceError(409,"Use a separate account for Platform Admin.");
      await db.query("INSERT INTO tm_platform_admin(user_id) VALUES ($1) ON CONFLICT(user_id) DO NOTHING",[id]);
    });
  } else if (kind === "company") {
    await bootstrapWorkspace(pool, id, workspaceId);
  } else throw new Error("Unknown administrator seed type.");
}

export async function runAdminSeed(kind = "company") {
  if (!["company", "platform"].includes(kind)) throw new Error("Unknown administrator seed type.");
  const prefix = kind === "platform" ? "ADMINPLATFORM" : "ADMIN";
  if (process.argv.includes("--help")) {
    console.log(`Run workspace migrations, set ${prefix}_SEED_EMAIL, ${prefix}_SEED_NAME and ${prefix}_SEED_PASSWORD in .env, then run pnpm auth:seed-${kind === "platform" ? "platform-admin" : "admin"}. Use --existing-user for an existing account. Existing passwords and company memberships are preserved. Platform seeding does not grant company access.`);
    return;
  }
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  if (existsSync(".env")) process.loadEnvFile(".env");
  for (const key of ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", `${prefix}_SEED_EMAIL`]) {
    if (!process.env[key]?.trim()) throw new Error(`Set ${key} in .env before seeding.`);
  }
  const { betterAuth } = await import("better-auth");
  const { authOptions, pool } = await import("../lib/auth-options.mjs");
  try {
    if (!(await pool.query("SELECT to_regclass($1) AS name", [kind === "platform" ? "tm_platform_admin" : "tm_membership"])).rows[0].name) {
      throw new Error("Set up workspace tables with pnpm workspace:migrate before seeding.");
    }
    const allowExisting = process.argv.includes("--existing-user");
    if(kind==="platform"){
      const current=(await pool.query('SELECT u.email FROM tm_platform_admin p JOIN "user" u ON u.id=p.user_id LIMIT 1')).rows[0];
      if(current&&current.email.toLowerCase()!==process.env.ADMINPLATFORM_SEED_EMAIL.trim().toLowerCase())
        throw new Error("The Platform Admin is already configured. Use that account.");
    }
    const generated = !allowExisting && !process.env[`${prefix}_SEED_PASSWORD`];
    const password = process.env[`${prefix}_SEED_PASSWORD`] || randomBytes(24).toString("base64url");
    let credentialFile;
    if (generated) {
      mkdirSync(".artifacts", { recursive: true });
      credentialFile = resolve(".artifacts", `${kind}-admin-credentials-${randomBytes(6).toString("hex")}.txt`);
      // Save before the database write so a failed filesystem write cannot lose a new password.
      writeFileSync(credentialFile, `Email: ${process.env[`${prefix}_SEED_EMAIL`].trim().toLowerCase()}\nPassword: ${password}\n`, { flag: "wx", mode: 0o600 });
    }
    const auth = betterAuth({ ...authOptions,
      emailAndPassword: { ...authOptions.emailAndPassword, autoSignIn: false },
      logger: { disabled: true },
    });
    const result = await seedAdmin({ pool, auth, email: process.env[`${prefix}_SEED_EMAIL`],
      name: process.env[`${prefix}_SEED_NAME`], password, allowExisting, seedPrefix: prefix });
    await initializeSeedAccess({ pool, id: result.id, kind, workspaceId: process.env.WORKSPACE_ID || "coliconstruct" });
    console.log(result.created ? `${kind === "platform" ? "Platform" : "Company"} admin account created.` : "Existing account preserved; password unchanged.");
    console.log(kind === "platform" ? "Platform administration initialized. No company membership was added." : "Company membership initialized. Existing roles and active state were preserved.");
    if (credentialFile) console.log(`Generated credentials saved privately to ${credentialFile}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runAdminSeed().catch(error => {
    // Avoid logging driver errors, connection strings, request bodies, or credentials.
    const safe = /^(Set |This account |No existing |ADMIN(?:PLATFORM)?_SEED_PASSWORD |Account creation )/.test(error.message);
    console.error(safe ? error.message : "Admin seed failed. Check the database connection, auth migrations, and local file permissions. Existing passwords were not reset.");
    process.exitCode = 1;
  });
}
