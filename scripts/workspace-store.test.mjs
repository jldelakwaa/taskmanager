import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace, listRecords, lookupAccount, mutateRecord } from "../lib/workspace-store.mjs";

// Real PostgreSQL SQL/constraints/transactions in ephemeral memory. No .env files,
// hosted credentials, production accounts, or persistent test database are used.
test("workspace database integration", async t => {
  const db = await PGlite.create();
  let queue = Promise.resolve();
  const query = async (sql, args) => {
    const result = args === undefined && sql.includes(";")
      ? (await db.exec(sql)).at(-1)
      : await db.query(sql, args);
    return { rows: result.rows ?? [], rowCount: result.affectedRows || result.rows?.length || 0 };
  };
  const pool = { connect: async () => {
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    return { query, release };
  } };
  const rejected = status => error => error.status === status;
  const save = (actor, resource, id, body, ws = "company") => mutateRecord(pool, ws, actor, resource, id, body);
  const list = (actor, resource, params, ws = "company") => listRecords(pool, ws, actor, resource, params);
  try {
    await db.exec(`CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL);
      CREATE TABLE "session" (id text PRIMARY KEY, "userId" text REFERENCES "user"(id));
      INSERT INTO "user" VALUES ('admin','Admin','admin@example.test'),('manager','Manager','manager@example.test'),('member','Member','member@example.test'),('outsider','Outsider','outsider@example.test'),('admin2','Second Admin','admin2@example.test');`);

    await t.test("migration preview is read-only; apply is repeatable and checksummed", async () => {
      assert.equal((await migrateWorkspace(pool)).length, 2);
      assert.equal((await query("SELECT to_regclass('tm_workspace') AS name")).rows[0].name, null);
      assert.equal((await migrateWorkspace(pool, true)).length, 2);
      assert.deepEqual(await migrateWorkspace(pool, true), []);
      const { name, checksum } = (await query("SELECT name, checksum FROM tm_migration ORDER BY name")).rows[0];
      await query("UPDATE tm_migration SET checksum='tampered' WHERE name=$1", [name]);
      await assert.rejects(migrateWorkspace(pool, true), /Applied migration changed/);
      await query("UPDATE tm_migration SET checksum=$1 WHERE name=$2", [checksum, name]);
    });

    await t.test("browser database role cannot read auth or workspace tables", async () => {
      await query("CREATE ROLE browser_test NOLOGIN");
      await query('GRANT USAGE ON SCHEMA public TO browser_test; GRANT SELECT ON ALL TABLES IN SCHEMA public TO browser_test;');
      await query("SET ROLE browser_test");
      try {
        assert.deepEqual((await query('SELECT * FROM "user"')).rows, []);
        assert.deepEqual((await query("SELECT * FROM tm_migration")).rows, []);
      } finally { await query("RESET ROLE"); }
    });

    await t.test("trusted bootstrap creates empty workspace without resetting membership", async () => {
      assert.deepEqual(await bootstrapWorkspace(pool, "admin", "company"), { created: true });
      assert.deepEqual(await bootstrapWorkspace(pool, "admin", "company"), { created: false });
      assert.equal((await list("admin", "tasks")).items.length, 0);
      assert.equal((await list("admin", "projects")).items.length, 0);
      await assert.rejects(bootstrapWorkspace(pool, "missing", "invalid"), rejected(400));
      assert.equal((await query("SELECT * FROM tm_workspace WHERE id='invalid'")).rowCount, 0);
      await save("admin", "members", "manager", { role: "Manager" });
      await save("admin", "members", "member", { role: "Member" });
    });

    let project, task;
    await t.test("company membership and roles enforced on reads and writes", async () => {
      await assert.rejects(list("outsider", "tasks"), rejected(403));
      await assert.rejects(save("member", "projects", null, { name: "Forged" }), rejected(403));
      await assert.rejects(save("manager", "members", "outsider", { role: "Admin" }), rejected(403));
      await assert.rejects(list("member", "members"), rejected(403));
      assert.equal((await list("member", "workspace")).viewer.role, "Member");
      const publicDirectory = (await list("member", "directory")).items;
      assert.equal(publicDirectory.length, 3);
      assert.ok(publicDirectory.every(item => !Object.hasOwn(item, "email")));
      assert.equal((await lookupAccount(pool, "company", "admin", { email: "MEMBER@example.test" })).id, "member");
      await assert.rejects(lookupAccount(pool, "company", "member", { email: "admin@example.test" }), rejected(403));
      await assert.rejects(lookupAccount(pool, "company", "admin", { email: "missing@example.test" }), rejected(404));
      project = await save("manager", "projects", null, { name: "Site works" });
      task = await save("manager", "tasks", null, { title: "Inspect site", projectId: project.id, assigneeId: "member", allDayDate: "2026-10-29" });
      assert.equal(task.version, 1);
      assert.equal((await list("member", "tasks")).items.length, 1);
      await assert.rejects(save("member", "tasks", task.id, { version: 1, title: "Change title" }), rejected(403));
      await assert.rejects(save("manager", "tasks", null, { title: "Forged workspace", projectId: project.id, workspaceId: "other" }), rejected(400));
    });

    await t.test("cross-workspace IDs cannot expose or mutate records", async () => {
      await bootstrapWorkspace(pool, "outsider", "other");
      const otherProject = await save("outsider", "projects", null, { name: "Other" }, "other");
      const otherTask = await save("outsider", "tasks", null, { title: "Other task", projectId: otherProject.id }, "other");
      await assert.rejects(save("admin", "tasks", otherTask.id, { version: 1, status: "Done" }), rejected(404));
      await assert.rejects(save("admin", "tasks", null, { title: "Cross project", projectId: otherProject.id }), rejected(400));
      await assert.rejects(save("admin", "projects", otherProject.id, { version: 1, name: "Attack" }), rejected(404));
      assert.equal((await list("admin", "tasks")).items.length, 1);
    });

    await t.test("completion/reopen preserve events and reject stale concurrent edits", async () => {
      const results = await Promise.allSettled([
        save("member", "tasks", task.id, { version: 1, status: "Done" }),
        save("manager", "tasks", task.id, { version: 1, status: "On Hold" }),
      ]);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      assert.equal(results.find(result => result.status === "rejected").reason.status, 409);
      task = results.find(result => result.status === "fulfilled").value;
      assert.equal(task.status, "Done");
      assert.ok(task.completed_at);
      task = await save("member", "tasks", task.id, { version: task.version, status: "In progress" });
      assert.equal(task.completed_at, null);
      const events = (await list("member", "activity")).items;
      assert.equal(events.length, 3);
      assert.equal(events[1].after_value.status, "Done");
      assert.equal(events[2].before_value.status, "Done");
    });

    await t.test("activity insert failure rolls back task change atomically", async () => {
      await db.exec(`CREATE FUNCTION fail_activity() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$;
        CREATE TRIGGER fail_activity BEFORE INSERT ON tm_activity FOR EACH ROW EXECUTE FUNCTION fail_activity();`);
      await assert.rejects(save("member", "tasks", task.id, { version: task.version, status: "Done" }), /test failure/);
      const saved = (await list("member", "tasks")).items[0];
      assert.equal(saved.version, task.version);
      assert.equal(saved.status, "In progress");
      await db.exec("DROP TRIGGER fail_activity ON tm_activity; DROP FUNCTION fail_activity();");
    });

    await t.test("database duplicate protection, archive rules, and stable project IDs", async () => {
      await assert.rejects(save("admin", "projects", null, { name: " SITE   WORKS " }), error => error.code === "23505");
      project = await save("admin", "projects", project.id, { version: project.version, name: "Renamed", archived: true });
      assert.equal((await list("member", "tasks")).items[0].project_id, project.id);
      await assert.rejects(save("admin", "tasks", null, { title: "Bad assignment", projectId: project.id }), rejected(400));
      task = await save("member", "tasks", task.id, { version: task.version, status: "On Hold" });
      assert.equal(task.status, "On Hold");
      project = await save("admin", "projects", project.id, { version: project.version, archived: false });
    });

    await t.test("schedule validation and pagination", async () => {
      for (const bad of [{ dueDate: "2026-02-30" }, { dueDate: "0000-01-01" }, { scheduledStart: "2026-10-29T10:00:00" }, { scheduledStart: "2026-02-30T10:00:00Z" }, { scheduledStart: "2026-10-29T24:00:00Z" }, { scheduledStart: "2026-10-29T10:00:00Z", scheduledEnd: "2026-10-29T09:00:00Z", allDayDate: null }]) {
        await assert.rejects(save("admin", "tasks", task.id, { version: task.version, ...bad }), rejected(400));
      }
      await save("admin", "projects", null, { name: "Project 2" });
      await save("admin", "projects", null, { name: "Project 3" });
      const first = await list("admin", "projects", { limit: 2 });
      const second = await list("admin", "projects", { limit: 2, cursor: first.nextCursor });
      assert.equal(first.items.length, 2);
      assert.equal(second.items.length, 1);
      assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 3);
      assert.equal(second.nextCursor, null);
      await assert.rejects(list("admin", "tasks", { limit: 9999 }), rejected(400));
    });

    await t.test("deactivation revokes sessions, preserves tasks, and blocks new assignments", async () => {
      await query('INSERT INTO "session" VALUES ($1,$2)', ["member-session", "member"]);
      const member = (await list("admin", "members")).items.find(item => item.user_id === "member");
      await save("admin", "members", "member", { version: member.version, active: false });
      assert.equal((await query('SELECT * FROM "session" WHERE "userId"=$1', ["member"])).rowCount, 0);
      assert.equal((await list("admin", "tasks")).items[0].assignee_id, "member");
      await assert.rejects(list("member", "tasks"), rejected(403));
      await assert.rejects(save("admin", "tasks", null, { title: "Inactive assignee", projectId: project.id, assigneeId: "member" }), rejected(400));
      const renamed = await save("admin", "workspace", null, { version: 1, name: "Company workspace", weekStartsOn: "Monday" });
      assert.equal(renamed.version, 2);
      await assert.rejects(save("admin", "workspace", null, { version: 1, name: "Stale" }), rejected(409));
    });

    await t.test("last admin cannot be removed, including overlapping demotions", async () => {
      await assert.rejects(save("admin", "members", "admin", { version: 1, active: false }), rejected(409));
      await save("admin", "members", "admin2", { role: "Admin" });
      const results = await Promise.allSettled([
        save("admin", "members", "admin2", { version: 1, active: false }),
        save("admin2", "members", "admin", { version: 1, active: false }),
      ]);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      assert.equal((await query("SELECT count(*)::int AS count FROM tm_membership WHERE workspace_id='company' AND role='Admin' AND active")).rows[0].count, 1);
    });

    await t.test("a Member cannot read or change another assignee's task in the same workspace", async () => {
      await save("outsider", "members", "manager", { role: "Member" }, "other");
      const otherTask = (await list("outsider", "tasks", {}, "other")).items[0];
      assert.equal((await list("manager", "tasks", {}, "other")).items.length, 0);
      assert.equal((await list("manager", "activity", {}, "other")).items.length, 0);
      await assert.rejects(save("manager", "tasks", otherTask.id, { version: otherTask.version, status: "Done" }, "other"), rejected(404));
      await assert.rejects(save("manager", "tasks", null, { title: "Unauthorized creation", projectId: otherTask.project_id }, "other"), rejected(403));
    });
  } finally { await db.close(); }
});
