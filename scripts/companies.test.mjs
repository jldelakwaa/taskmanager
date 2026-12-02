import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import {
  listRecords,
  lookupAccount,
  mutateRecord,
  readWorkspaceSnapshot,
} from "../lib/workspace-store.mjs";
import { readActivity } from "../lib/workspace-reports.mjs";
import {
  acceptInvitation,
  createCompany,
  inviteToCompany,
  listCompanies,
  listInvitations,
  platformCompanies,
  platformCompanyDetails,
  requestCompanyAccess,
  resolveCompany,
  resolveCompanyContext,
  revokeInvitation,
  setCompanySuspended,
  transferCompanyOwner,
} from "../lib/company-store.mjs";

function adapter(db) {
  let queue = Promise.resolve();
  const query = async (sql, args) => {
    const result =
      args === undefined && sql.includes(";")
        ? (await db.exec(sql)).at(-1)
        : await db.query(sql, args);
    return {
      rows: result.rows || [],
      rowCount: result.affectedRows || result.rows?.length || 0,
    };
  };
  return {
    query,
    connect: async () => {
      const prior = queue;
      let release;
      queue = new Promise((resolve) => {
        release = resolve;
      });
      await prior;
      return { query, release };
    },
  };
}
const rejected = (status) => (error) => error.status === status;
const token = (invitation) => invitation.path.split("#")[1];
const users = `CREATE TABLE "user"(id text PRIMARY KEY,name text NOT NULL,email text UNIQUE NOT NULL,"emailVerified" boolean DEFAULT true,"createdAt" timestamptz DEFAULT now());
  CREATE TABLE "session"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));
  CREATE TABLE "account"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id),"providerId" text);
  INSERT INTO "user"(id,name,email) VALUES ('alice','Alice','alice@example.test'),('bob','Bob','bob@example.test'),('staff','Staff','staff@example.test'),('stranger','Stranger','stranger@example.test'),('platform','Platform','platform@example.test'),('unverified','Unverified','unverified@example.test');
  UPDATE "user" SET "emailVerified"=false WHERE id='unverified';`;

test("company migration preserves the existing company, business records and roles", async () => {
  const db = await PGlite.create();
  const pool = adapter(db);
  try {
    await db.exec(users);
    await db.exec(
      "CREATE TABLE tm_migration(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz DEFAULT now())",
    );
    for (const name of ["001_workspace.sql", "002_server_only_access.sql"]) {
      const sql = readFileSync(
        new URL(`../db/migrations/${name}`, import.meta.url),
        "utf8",
      ).replace(/\r\n/g, "\n");
      await db.exec(sql);
      await db.query("INSERT INTO tm_migration(name,checksum) VALUES ($1,$2)", [
        name,
        createHash("sha256").update(sql).digest("hex"),
      ]);
    }
    await db.exec(`INSERT INTO tm_workspace(id,name) VALUES ('coliconstruct','Coliconstruct');
      INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ('coliconstruct','alice','Admin');
      INSERT INTO tm_project(id,workspace_id,name) VALUES ('11111111-1111-4111-8111-111111111111','coliconstruct','Existing project');
      INSERT INTO tm_task(id,workspace_id,project_id,title,created_by) VALUES ('22222222-2222-4222-8222-222222222222','coliconstruct','11111111-1111-4111-8111-111111111111','Existing task','alice');`);
    const prior = (await db.query("SELECT to_jsonb(t) AS data FROM tm_task t"))
      .rows;
    assert.deepEqual(await migrateWorkspace(pool), ["003_companies.sql", "004_company_roles.sql"]);
    assert.deepEqual(await migrateWorkspace(pool, true), ["003_companies.sql", "004_company_roles.sql"]);
    assert.deepEqual(
      (await db.query("SELECT to_jsonb(t) AS data FROM tm_task t")).rows,
      prior,
    );
    const company = (
      await db.query("SELECT id,slug,owner_user_id,logo_url FROM tm_workspace")
    ).rows[0];
    assert.deepEqual(company, {
      id: "coliconstruct",
      slug: "coliconstruct",
      owner_user_id: "alice",
      logo_url: "/brand/coliconstruct-logo.png",
    });
    assert.deepEqual(await migrateWorkspace(pool, true), []);
  } finally {
    await db.close();
  }
});

test("multiple companies, onboarding, invitations, ownership and platform isolation", async (t) => {
  const db = await PGlite.create();
  const pool = adapter(db);
  let alpha, beta, alphaProject, betaProject, alphaTask;
  const save = (company, user, resource, id, body) =>
    mutateRecord(pool, company.id, user, resource, id, body);
  try {
    await db.exec(users);
    await migrateWorkspace(pool, true);
    await t.test(
      "verified owners create empty companies; identity and role fields cannot be forged",
      async () => {
        await assert.rejects(
          createCompany(pool, "unverified", {
            name: "Bad",
            slug: "unverified-company",
          }),
          rejected(403),
        );
        await assert.rejects(
          createCompany(pool, "alice", {
            name: "Bad",
            slug: "bad-company",
            role: "Admin",
          }),
          rejected(400),
        );
        alpha = await createCompany(pool, "alice", {
          name: "Alpha",
          slug: "alpha-company",
        });
        beta = await createCompany(pool, "bob", {
          name: "Beta",
          slug: "beta-company",
        });
        assert.deepEqual(
          (await listCompanies(pool, "alice")).items.map((item) => item.id),
          [alpha.id],
        );
        assert.deepEqual((await listCompanies(pool, "stranger")).items, []);
        assert.equal(
          (await listRecords(pool, alpha.id, "alice", "tasks")).items.length,
          0,
        );
        await assert.rejects(
          createCompany(pool, "bob", {
            name: "Duplicate",
            slug: "alpha-company",
          }),
          (error) => error.code === "23505",
        );
        alphaProject = await save(alpha, "alice", "projects", null, {
          name: "Private Alpha",
        });
        betaProject = await save(beta, "bob", "projects", null, {
          name: "Private Beta",
        });
        alphaTask = await save(alpha, "alice", "tasks", null, {
          title: "Alpha confidential",
          projectId: alphaProject.id,
        });
        await save(beta, "bob", "tasks", null, {
          title: "Beta confidential",
          projectId: betaProject.id,
        });
      },
    );
    await t.test(
      "pending accounts and exact-email lookup stay inside the intended company",
      async () => {
        await assert.rejects(
          requestCompanyAccess(pool, "unverified", { slug: alpha.slug }),
          rejected(403),
        );
        await requestCompanyAccess(pool, "staff", { slug: alpha.slug });
        assert.deepEqual(
          (await listRecords(pool, alpha.id, "alice", "accounts")).items.map(
            (item) => item.id,
          ),
          ["staff"],
        );
        assert.deepEqual(
          (await listRecords(pool, beta.id, "bob", "accounts")).items,
          [],
        );
        await assert.rejects(
          lookupAccount(pool, beta.id, "bob", { email: "staff@example.test" }),
          rejected(404),
        );
        await assert.rejects(
          save(beta, "bob", "members", "staff", { role: "Admin" }),
          rejected(403),
        );
        await save(alpha, "alice", "members", "staff", { role: "Member" });
        assert.equal(
          (await resolveCompany(pool, "staff")).toString(),
          alpha.id,
        );
      },
    );
    await t.test(
      "tenant IDs never grant access to tasks, snapshots, projects or report history",
      async () => {
        await assert.rejects(
          resolveCompany(pool, "bob", alpha.id),
          rejected(403),
        );
        await assert.rejects(
          readWorkspaceSnapshot(pool, alpha.id, "bob"),
          rejected(403),
        );
        await assert.rejects(
          listRecords(pool, alpha.id, "bob", "projects"),
          rejected(403),
        );
        await assert.rejects(
          save(beta, "bob", "tasks", alphaTask.id, {
            version: alphaTask.version,
            status: "Done",
          }),
          rejected(404),
        );
        await assert.rejects(
          save(beta, "bob", "tasks", null, {
            title: "Forged",
            projectId: alphaProject.id,
          }),
          rejected(400),
        );
        await assert.rejects(
          readActivity(pool, beta.id, "bob", "history", {
            taskId: alphaTask.id,
          }),
          rejected(404),
        );
        assert.ok(
          !JSON.stringify(
            await readWorkspaceSnapshot(pool, beta.id, "bob"),
          ).includes("Alpha confidential"),
        );
      },
    );
    await t.test(
      "invitations are company-scoped, hashed, verified-email-bound and one-use",
      async () => {
        const invite = await inviteToCompany(pool, beta.id, "bob", {
          email: "staff@example.test",
          role: "Member",
        });
        const stored = (
          await db.query("SELECT token_hash FROM tm_invitation WHERE id=$1", [
            invite.id,
          ])
        ).rows[0];
        assert.notEqual(stored.token_hash, token(invite));
        assert.ok(
          !JSON.stringify(await listInvitations(pool, beta.id, "bob")).includes(
            stored.token_hash,
          ),
        );
        assert.deepEqual(
          (await listInvitations(pool, alpha.id, "alice")).items,
          [],
        );
        await assert.rejects(
          revokeInvitation(pool, alpha.id, "alice", invite.id),
          rejected(404),
        );
        await assert.rejects(
          acceptInvitation(pool, "stranger", { token: token(invite) }),
          rejected(400),
        );
        await assert.rejects(
          acceptInvitation(pool, "unverified", { token: token(invite) }),
          rejected(403),
        );
        const results = await Promise.allSettled([
          acceptInvitation(pool, "staff", { token: token(invite) }),
          acceptInvitation(pool, "staff", { token: token(invite) }),
        ]);
        assert.equal(
          results.filter((result) => result.status === "fulfilled").length,
          1,
        );
        assert.equal(
          (await listRecords(pool, alpha.id, "staff", "workspace")).viewer.role,
          "Member",
        );
        assert.equal(
          (await listRecords(pool, beta.id, "staff", "workspace")).viewer.role,
          "Member",
        );
        assert.equal((await listCompanies(pool, "staff")).items.length, 2);
        await assert.rejects(resolveCompany(pool, "staff"), rejected(403));
        await assert.rejects(
          resolveCompany(pool, "staff", beta.id, alpha.id),
          rejected(409),
        );
        assert.equal(
          await resolveCompany(pool, "staff", alpha.id, alpha.id),
          alpha.id,
        );
        await assert.rejects(
          inviteToCompany(pool, beta.id, "staff", {
            email: "stranger@example.test",
          }),
          rejected(403),
        );
      },
    );
    await t.test(
      "expired/revoked/superseded invitation links cannot grant access",
      async () => {
        const old = await inviteToCompany(pool, alpha.id, "alice", {
          email: "stranger@example.test",
        });
        const next = await inviteToCompany(pool, alpha.id, "alice", {
          email: "stranger@example.test",
        });
        await assert.rejects(
          acceptInvitation(pool, "stranger", { token: token(old) }),
          rejected(400),
        );
        await revokeInvitation(pool, alpha.id, "alice", next.id);
        await assert.rejects(
          acceptInvitation(pool, "stranger", { token: token(next) }),
          rejected(400),
        );
        const expired = await inviteToCompany(pool, alpha.id, "alice", {
          email: "stranger@example.test",
        });
        await db.query(
          "UPDATE tm_invitation SET expires_at=now()-interval '1 day' WHERE id=$1",
          [expired.id],
        );
        await assert.rejects(
          acceptInvitation(pool, "stranger", { token: token(expired) }),
          rejected(400),
        );
        assert.equal((await listCompanies(pool, "stranger")).items.length, 0);
      },
    );
    await t.test(
      "deactivation in one company preserves the user's access and login to another",
      async () => {
        await db.query(
          "INSERT INTO \"session\" VALUES ('staff-session','staff')",
        );
        await save(alpha, "alice", "members", "staff", {
          version: 1,
          active: false,
        });
        await assert.rejects(
          resolveCompany(pool, "staff", alpha.id),
          rejected(403),
        );
        assert.equal(await resolveCompany(pool, "staff", beta.id), beta.id);
        assert.equal(
          (await db.query('SELECT * FROM "session" WHERE "userId"=\'staff\''))
            .rows.length,
          1,
        );
        await save(alpha, "alice", "members", "staff", {
          version: 2,
          active: true,
          role: "Admin",
        });
      },
    );
    await t.test(
      "company branding and ownership changes cannot affect another company",
      async () => {
        await assert.rejects(
          save(alpha, "staff", "members", "alice", {
            version: 1,
            active: false,
          }),
          rejected(409),
        );
        await assert.rejects(
          transferCompanyOwner(pool, alpha.id, "staff", {
            userId: "alice",
            version: 1,
          }),
          rejected(403),
        );
        await assert.rejects(
          save(alpha, "alice", "workspace", null, {
            version: 1,
            logoUrl: "javascript:alert(1)",
          }),
          rejected(400),
        );
        const settings = await save(alpha, "alice", "workspace", null, {
          version: 1,
          name: "Alpha renamed",
          logoUrl: "https://example.test/alpha.png",
        });
        assert.equal(
          (await listRecords(pool, beta.id, "bob", "workspace")).name,
          "Beta",
        );
        await assert.rejects(
          transferCompanyOwner(pool, alpha.id, "alice", {
            userId: "staff",
            version: 1,
          }),
          rejected(409),
        );
        await transferCompanyOwner(pool, alpha.id, "alice", {
          userId: "staff",
          version: settings.version,
        });
        await assert.rejects(
          save(alpha, "alice", "members", "staff", {
            version: 3,
            role: "Member",
          }),
          rejected(409),
        );
      },
    );
    await t.test(
      "platform privileges are separate, audited, and never imply business access",
      async () => {
        await assert.rejects(platformCompanies(pool, "alice"), rejected(403));
        await assert.rejects(
          setCompanySuspended(pool, "alice", beta.id, {
            version: 1,
            suspended: true,
          }),
          rejected(403),
        );
        await db.query(
          "INSERT INTO tm_platform_admin(user_id) VALUES ('platform')",
        );
        assert.equal(
          (await platformCompanies(pool, "platform")).items.length,
          2,
        );
        await assert.rejects(
          readWorkspaceSnapshot(pool, alpha.id, "platform"),
          rejected(403),
        );
        await setCompanySuspended(pool, "platform", beta.id, {
          version: 1,
          suspended: true,
        });
        await assert.rejects(
          resolveCompany(pool, "bob", beta.id),
          rejected(403),
        );
        await assert.rejects(
          readWorkspaceSnapshot(pool, beta.id, "bob"),
          rejected(403),
        );
        await assert.rejects(
          listRecords(pool, beta.id, "bob", "tasks"),
          rejected(403),
        );
        await assert.rejects(
          setCompanySuspended(pool, "platform", beta.id, {
            version: 1,
            suspended: false,
          }),
          rejected(409),
        );
        await setCompanySuspended(pool, "platform", beta.id, {
          version: 2,
          suspended: false,
        });
        assert.equal(
          (await listRecords(pool, beta.id, "bob", "tasks")).items.length,
          1,
        );
        assert.equal(
          (await db.query("SELECT * FROM tm_platform_audit")).rows.length,
          2,
        );
      },
    );
    await t.test("platform search and status filters apply before cursor pagination", async()=>{
      await db.query(`INSERT INTO tm_workspace(id,name,slug,owner_user_id,suspended)
        SELECT 'browse-'||lpad(n::text,3,'0'),'Browse company '||n,'browse-'||lpad(n::text,3,'0'),'alice',n%2=0 FROM generate_series(1,55) n`);
      await db.query("INSERT INTO tm_membership(workspace_id,user_id,role) SELECT id,'alice','Admin' FROM tm_workspace WHERE id LIKE 'browse-%'");
      const first=await platformCompanies(pool,"platform",{search:" BROWSE "});
      const next=await platformCompanies(pool,"platform",{search:"browse",cursor:first.nextCursor});
      assert.equal(first.items.length,50); assert.equal(next.items.length,5); assert.equal(next.nextCursor,null);
      assert.equal(new Set([...first.items,...next.items].map(row=>row.id)).size,55);
      const active=await platformCompanies(pool,"platform",{search:"browse",status:"active"});
      const paused=await platformCompanies(pool,"platform",{search:"browse",status:"paused"});
      assert.equal(active.items.length,28); assert.equal(paused.items.length,27);
      assert.ok(active.items.every(row=>!row.suspended)); assert.ok(paused.items.every(row=>row.suspended));
      assert.equal((await platformCompanies(pool,"platform",{search:"' OR 1=1 --"})).items.length,0);
      await assert.rejects(platformCompanies(pool,"platform",{status:"deleted"}),rejected(400));
      await assert.rejects(platformCompanies(pool,"platform",{search:"x".repeat(121)}),rejected(400));
      await assert.rejects(platformCompanies(pool,"bob",{search:"Browse"}),rejected(403));
    });
    await t.test("only company admins and members are assignable; platform details never grant business access", async () => {
      await assert.rejects(inviteToCompany(pool, alpha.id, "alice", {email:"stranger@example.test",role:"Manager"}), rejected(400));
      const membershipVersion=(await db.query("SELECT version FROM tm_membership WHERE workspace_id=$1 AND user_id='staff'",[alpha.id])).rows[0].version;
      await assert.rejects(save(alpha,"alice","members","staff",{role:"Manager",version:membershipVersion}), rejected(400));
      await assert.rejects(db.query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ($1,'stranger','Manager')",[alpha.id]), error=>error.code==="23514");
      await assert.rejects(platformCompanyDetails(pool,"bob",alpha.id),rejected(403));
      await assert.rejects(platformCompanyDetails(pool,"platform","missing"),rejected(404));
      const details=await platformCompanyDetails(pool,"platform",alpha.id);
      assert.equal(details.can_administer,false);
      assert.equal(details.owner_email,"staff@example.test");
      assert.ok(details.administrators.some(admin=>admin.email==="alice@example.test"));
      assert.equal(Object.hasOwn(details,"tasks"),false);
      await assert.rejects(readWorkspaceSnapshot(pool,alpha.id,"platform"),rejected(403));
    });
    await t.test("navigation and directory reads each use one database round trip with live access checks", async () => {
      let statements=0;
      const measured={query:async(...args)=>{statements++;return pool.query(...args);}};
      const operations=[
        ()=>listCompanies(measured,"alice"),
        ()=>resolveCompanyContext(measured,"alice",alpha.id),
        ()=>platformCompanies(measured,"platform"),
        ()=>platformCompanyDetails(measured,"platform",alpha.id),
      ];
      for(const operation of operations){statements=0;await operation();assert.equal(statements,1);}
      statements=0;
      await assert.rejects(platformCompanies(measured,"bob"),rejected(403));
      assert.equal(statements,1);
      const context=await resolveCompanyContext(measured,"alice",alpha.id);
      assert.equal(context.role,"Admin");assert.equal(context.platformAdmin,false);
      assert.ok(context.companyCount>1);
    });
    await t.test(
      "new company tables deny direct browser-role access",
      async () => {
        await db.exec(
          "CREATE ROLE company_browser NOLOGIN; GRANT USAGE ON SCHEMA public TO company_browser; GRANT SELECT ON ALL TABLES IN SCHEMA public TO company_browser; SET ROLE company_browser;",
        );
        try {
          for (const table of [
            "tm_invitation",
            "tm_join_request",
            "tm_platform_admin",
            "tm_platform_audit",
          ]) {
            assert.deepEqual(
              (await db.query(`SELECT * FROM ${table}`)).rows,
              [],
            );
          }
        } finally {
          await db.exec("RESET ROLE");
        }
      },
    );
  } finally {
    await db.close();
  }
});


test("role constraint upgrade refuses ambiguous legacy managers without changing their access", async () => {
  const db=await PGlite.create(), pool=adapter(db);
  try {
    await db.exec(users);
    await db.exec("CREATE TABLE tm_migration(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz DEFAULT now())");
    for(const name of ["001_workspace.sql","002_server_only_access.sql","003_companies.sql"]) {
      const sql=readFileSync(new URL(`../db/migrations/${name}`,import.meta.url),"utf8").replace(/\r\n/g,"\n");
      await db.exec(sql);
      await db.query("INSERT INTO tm_migration(name,checksum) VALUES ($1,$2)",[name,createHash("sha256").update(sql).digest("hex")]);
    }
    await db.exec("INSERT INTO tm_workspace(id,name,slug) VALUES ('legacy','Legacy','legacy'); INSERT INTO tm_membership(workspace_id,user_id,role) VALUES ('legacy','bob','Manager')");
    await assert.rejects(migrateWorkspace(pool,true),/Convert legacy Manager/);
    assert.equal((await db.query("SELECT role FROM tm_membership WHERE user_id='bob'")).rows[0].role,"Manager");
    assert.deepEqual(await migrateWorkspace(pool),["004_company_roles.sql"]);
    await db.query("UPDATE tm_membership SET role='Member' WHERE user_id='bob'");
    assert.deepEqual(await migrateWorkspace(pool,true),["004_company_roles.sql"]);
    await assert.rejects(db.query("UPDATE tm_membership SET role='Manager' WHERE user_id='bob'"),error=>error.code==="23514");
  } finally { await db.close(); }
});
