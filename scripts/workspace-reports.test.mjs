import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace, mutateRecord } from "../lib/workspace-store.mjs";
import { readActivity } from "../lib/workspace-reports.mjs";

test("historical report and task history integration", async t => {
  const db = await PGlite.create();
  let queue = Promise.resolve();
  const query = async (sql, args) => {
    const result = args === undefined && sql.includes(";") ? (await db.exec(sql)).at(-1) : await db.query(sql, args);
    return { rows: result.rows ?? [], rowCount: result.affectedRows || result.rows?.length || 0 };
  };
  const pool = { connect: async () => {
    const previous = queue; let release; queue = new Promise(resolve => { release = resolve; }); await previous;
    return { query, release };
  } };
  const save = (actor, resource, id, body, ws = "company") => mutateRecord(pool, ws, actor, resource, id, body);
  const report = (actor, filters, ws = "company") => readActivity(pool, ws, actor, "report", filters);
  const history = (actor, taskId, ws = "company") => readActivity(pool, ws, actor, "history", { taskId });
  const rejected = status => error => error.status === status;
  async function stamp(instant) { await query("UPDATE tm_activity SET created_at=$1 WHERE id=(SELECT max(id) FROM tm_activity)", [instant]); }
  let task, sourceProject, targetProject;
  try {
    await db.exec(`CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL, "emailVerified" boolean DEFAULT true);
      CREATE TABLE "session" (id text PRIMARY KEY, "userId" text REFERENCES "user"(id));
      INSERT INTO "user" VALUES ('admin','Admin','admin@example.test'),('worker1','Worker One','one@example.test'),('worker2','Worker Two','two@example.test'),('outsider','Outsider','out@example.test');`);
    await migrateWorkspace(pool, true);
    await bootstrapWorkspace(pool, "admin", "company");
    await query("INSERT INTO tm_join_request(workspace_id,user_id) VALUES ('company','worker1'),('company','worker2')");
    await save("admin", "members", "worker1", { role: "Member" });
    await save("admin", "members", "worker2", { role: "Member" });
    sourceProject = await save("admin", "projects", null, { name: "Source" });
    targetProject = await save("admin", "projects", null, { name: "Target" });

    await t.test("local-day boundaries and genuine actor attribution", async () => {
      task = await save("admin", "tasks", null, { title: "Original inspection", projectId: sourceProject.id, assigneeId: "worker1", allDayDate: "2026-11-02" });
      await stamp("2026-10-28T15:59:59Z");
      task = await save("worker1", "tasks", task.id, { version: task.version, status: "In progress" }); await stamp("2026-10-28T16:00:00Z");
      task = await save("worker1", "tasks", task.id, { version: task.version, status: "Done" }); await stamp("2026-10-29T15:59:59.999Z");
      const result = await report("admin", { date: "2026-10-29" });
      assert.equal(result.summary.events, 2); assert.equal(result.summary.completed, 1); assert.equal(result.summary.started, 1);
      assert.ok(result.items.every(item => item.actorId === "worker1"));
      assert.equal(result.items[0].action, "Completed");
      assert.deepEqual(result.items[0].changes.find(change => change.field === "status"), { field: "status", label: "Status", kind: "text", before: "In progress", after: "Done" });
      assert.ok(!JSON.stringify(result).includes("@example.test"));
      assert.ok(!Object.hasOwn(result.items[0], "after_value"));
    });

    await t.test("later rename, reassignment, rescheduling, and archival cannot rewrite past work", async () => {
      task = await save("admin", "tasks", task.id, { version: task.version, title: "Renamed inspection", projectId: targetProject.id, assigneeId: "worker2", allDayDate: "2026-11-03" }); await stamp("2026-10-29T16:00:00Z");
      task = await save("worker2", "tasks", task.id, { version: task.version, status: "In progress" }); await stamp("2026-10-29T16:01:00Z");
      task = await save("worker2", "tasks", task.id, { version: task.version, status: "Done" }); await stamp("2026-10-29T16:02:00Z");
      task = await save("worker2", "tasks", task.id, { version: task.version, status: "On Hold" }); await stamp("2026-10-29T16:03:00Z");
      task = await save("worker2", "tasks", task.id, { version: task.version, status: "Done" }); await stamp("2026-10-29T16:04:00Z");
      task = await save("admin", "tasks", task.id, { version: task.version, archived: true }); await stamp("2026-10-29T16:05:00Z");
      const past = await report("worker1", { date: "2026-10-29", projectId: sourceProject.id });
      assert.equal(past.summary.completed, 1); assert.equal(past.items.length, 2);
      assert.equal((await report("worker1", { date: "2026-10-29", projectId: sourceProject.id.toUpperCase() })).items.length, 2);
      assert.ok(past.items.every(item => item.title === "Original inspection" && item.projectId === sourceProject.id));
      assert.equal((await report("worker2", { date: "2026-10-29" })).items.length, 0);
      assert.equal((await report("admin", { date: "2026-10-29", projectId: targetProject.id })).items.length, 0);
      const nextDay = await report("worker2", { date: "2026-10-30" });
      assert.equal(nextDay.summary.completed, 1); assert.equal(nextDay.summary.reopened, 1); assert.equal(nextDay.summary.on_hold, 1);
      assert.equal(nextDay.items.filter(item => item.action === "Completed").length, 2);
      assert.equal((await history("worker1", task.id)).items.length, 2);
      const currentHistory = await history("worker2", task.id);
      assert.equal(currentHistory.items.length, 9);
      assert.ok(currentHistory.items.some(item => item.changes.some(change => change.field === "assignee_id" && change.before === "Worker One" && change.after === "Worker Two")));
    });

    await t.test("membership and event/history scopes cannot be forged", async () => {
      await assert.rejects(report("outsider", { date: "2026-10-29" }), rejected(403));
      await assert.rejects(report("worker1", { date: "2026-10-29", userId: "worker2" }), rejected(403));
      await bootstrapWorkspace(pool, "outsider", "other");
      const project = await save("outsider", "projects", null, { name: "Private" }, "other");
      const otherTask = await save("outsider", "tasks", null, { title: "Other workspace secret", projectId: project.id }, "other");
      await assert.rejects(history("admin", otherTask.id), rejected(404));
      await assert.rejects(history("worker1", otherTask.id), rejected(404));
      assert.ok(!JSON.stringify(await report("admin", { date: "2026-10-29" })).includes("Other workspace secret"));
      for (const filters of [{ date: "2026-02-30" }, { date: "0000-01-01" }, { date: "2026-10-29", limit: 101 }, { date: "2026-10-29", cursor: "bad" }, { date: "2026-10-29", projectId: "bad" }, { date: "2026-10-29", workspaceId: "other" }]) {
        await assert.rejects(report("admin", filters), rejected(400));
      }
    });

    await t.test("summary includes all events across cursor pages without duplicate rows", async () => {
      await bootstrapWorkspace(pool, "admin", "paging");
      const project = await save("admin", "projects", null, { name: "Paging" }, "paging");
      const row = await save("admin", "tasks", null, { title: "Paging task", projectId: project.id }, "paging");
      await query(`INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at)
        SELECT 'paging',$1,'admin','task.updated',to_jsonb(t),to_jsonb(t),'2026-10-29T05:00:00Z'::timestamptz
        FROM tm_task t CROSS JOIN generate_series(1,105) WHERE t.id=$1`, [row.id]);
      // Move the setup creation off the report day.
      await query("UPDATE tm_activity SET created_at='2026-10-28T00:00:00Z' WHERE workspace_id='paging' AND before_value IS NULL");
      let cursor; const ids = [];
      do {
        const result = await report("admin", { date: "2026-10-29", limit: 50, ...(cursor ? { cursor } : {}) }, "paging");
        assert.equal(result.summary.events, 105); assert.equal(result.summary.tasks, 1);
        ids.push(...result.items.map(item => item.id)); cursor = result.nextCursor;
      } while (cursor);
      assert.equal(ids.length, 105); assert.equal(new Set(ids).size, 105);
    });

    await t.test("DST day uses local midnight bounds rather than a fixed 24 hours", async () => {
      await bootstrapWorkspace(pool, "admin", "dst");
      await save("admin", "workspace", null, { version: 1, timezone: "America/New_York" }, "dst");
      const project = await save("admin", "projects", null, { name: "DST" }, "dst");
      const row = await save("admin", "tasks", null, { title: "DST task", projectId: project.id }, "dst");
      await query("UPDATE tm_activity SET created_at='2026-10-28T00:00:00Z' WHERE workspace_id='dst'");
      for (const instant of ["2026-11-01T04:00:00Z", "2026-11-02T04:59:59Z", "2026-11-02T05:00:00Z"]) {
        await query(`INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at)
          SELECT 'dst',id,'admin','task.updated',to_jsonb(t),to_jsonb(t),$2::timestamptz FROM tm_task t WHERE id=$1`, [row.id, instant]);
      }
      assert.equal((await report("admin", { date: "2026-11-01" }, "dst")).summary.events, 2);
    });
  } finally { await db.close(); }
});
