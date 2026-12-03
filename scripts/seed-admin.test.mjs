import test from "node:test";
import assert from "node:assert/strict";
import { seedAdmin, initializeSeedAccess } from "./seed-admin.mjs";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { listCompanies } from "../lib/company-store.mjs";

test("new admin uses auth hashing API and normalized email", async () => {
  let saved;
  const pool = { query: async (_sql, values) => {
    assert.deepEqual(values, ["owner@example.com"]);
    return { rows: saved ? [saved] : [] };
  } };
  const auth = { api: { signUpEmail: async ({ body }) => {
    assert.equal(body.email, "owner@example.com");
    assert.equal(body.password, "test-password-for-seed");
    saved = { id: "seeded-user" };
    return { user: saved };
  } } };
  assert.deepEqual(await seedAdmin({ pool, auth, email: " Owner@Example.com ", password: "test-password-for-seed" }), { id: "seeded-user", created: true });
});

test("existing account requires explicit promotion and never calls signup", async () => {
  const options = { pool: { query: async () => ({ rows: [{ id: "existing" }] }) }, auth: {}, email: "owner@example.com" };
  await assert.rejects(seedAdmin(options), /--existing-user/);
  assert.deepEqual(await seedAdmin({ ...options, allowExisting: true }), { id: "existing", created: false });
});

test("synthetic duplicate response cannot grant admin to a raced signup", async () => {
  let calls = 0;
  await assert.rejects(seedAdmin({
    pool: { query: async () => ({ rows: ++calls === 1 ? [] : [{ id: "other-user" }] }) },
    auth: { api: { signUpEmail: async () => ({ user: { id: "synthetic-user" } }) } },
    email: "owner@example.com", password: "test-password-for-seed",
  }), /could not be confirmed/);
});

test("invalid email or password never creates an account", async () => {
  await assert.rejects(seedAdmin({ email: "bad" }), /valid email/);
  await assert.rejects(seedAdmin({ email: "owner@example.com", pool: { query: async () => ({ rows: [] }) }, password: "short" }), /12-128/);
});

test("existing-account mode cannot silently create a new login account", async () => {
  await assert.rejects(seedAdmin({ email: "missing@example.com", allowExisting: true,
    pool: { query: async () => ({ rows: [] }) }, auth: {},
  }), /No existing account/);
});

test("platform seed validates its own settings before account creation", async () => {
  await assert.rejects(seedAdmin({email:"invalid",seedPrefix:"ADMINPLATFORM"}), /ADMINPLATFORM_SEED_EMAIL/);
  await assert.rejects(seedAdmin({email:"platform@example.test",password:"short",seedPrefix:"ADMINPLATFORM",pool:{query:async()=>({rows:[]})}}), /ADMINPLATFORM_SEED_PASSWORD/);
});

test("company and platform seeds grant separate, repeatable access without promoting existing members", async () => {
  const db=await PGlite.create();
  const query=async(sql,params)=>{
    const result=params===undefined && sql.includes(";") ? (await db.exec(sql)).at(-1) : await db.query(sql,params);
    return {rows:result.rows||[],rowCount:result.affectedRows||result.rows?.length||0};
  };
  const pool={query,connect:async()=>({query,release(){}})};
  try {
    await db.exec(`CREATE TABLE "user"(id text PRIMARY KEY,name text,email text,"emailVerified" boolean DEFAULT false);
      CREATE TABLE "account"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));
      CREATE TABLE "session"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));
      INSERT INTO "user"(id,name,email) VALUES ('company','Company Admin','company@example.test'),('platform','Platform Admin','platform@example.test'),('member','Member','member@example.test');`);
    await migrateWorkspace(pool,true);
    await initializeSeedAccess({pool,id:"company",kind:"company"});
    await initializeSeedAccess({pool,id:"platform",kind:"platform"});
    await initializeSeedAccess({pool,id:"company",kind:"company"});
    await initializeSeedAccess({pool,id:"platform",kind:"platform"});
    const company=await listCompanies(pool,"company"), platform=await listCompanies(pool,"platform");
    assert.equal(company.platformAdmin,false);
    assert.equal(company.items.length,1);
    assert.equal(company.items[0].role,"Admin");
    assert.equal(platform.platformAdmin,true);
    assert.deepEqual(platform.items,[]);
    assert.equal((await query("SELECT count(*)::int AS n FROM tm_platform_admin")).rows[0].n,1);
    assert.equal((await query("SELECT count(*)::int AS n FROM tm_audit")).rows[0].n,1);
    await query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ('coliconstruct','member','Member')");
    await initializeSeedAccess({pool,id:"member",kind:"company"});
    assert.equal((await query("SELECT role FROM tm_membership WHERE user_id='member'")).rows[0].role,"Member");
    await assert.rejects(initializeSeedAccess({pool,id:"missing",kind:"platform"}),error=>error.status===409);
    await assert.rejects(initializeSeedAccess({pool,id:"company",kind:"platform"}),error=>error.status===409);
    await assert.rejects(initializeSeedAccess({pool,id:"platform",kind:"company"}),error=>error.status===409);
    await assert.rejects(initializeSeedAccess({pool,id:"company",kind:"unknown"}),/Unknown administrator/);
  } finally {await db.close();}
});
