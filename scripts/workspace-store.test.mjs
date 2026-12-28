import test from "node:test";
import { readUserProfile, saveUserProfile } from "../lib/user-profile.mjs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace, listRecords, lookupAccount, mutateRecord, readWorkspaceAccess, readWorkspaceSnapshot } from "../lib/workspace-store.mjs";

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
    await db.exec(`CREATE TABLE "user" (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL, "emailVerified" boolean NOT NULL DEFAULT false, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now());
      CREATE TABLE "account" (id text PRIMARY KEY, "userId" text REFERENCES "user"(id), "providerId" text, "accessToken" text);
      CREATE TABLE "session" (id text PRIMARY KEY, "userId" text REFERENCES "user"(id));
      INSERT INTO "user" VALUES ('admin','Admin','admin@example.test'),('manager','Manager','manager@example.test'),('member','Member','member@example.test'),('outsider','Outsider','outsider@example.test'),('admin2','Second Admin','admin2@example.test');`);

    await t.test("migration preview is read-only; apply is repeatable and checksummed", async () => {
      assert.equal((await migrateWorkspace(pool)).length, 18);
      assert.equal((await query("SELECT to_regclass('tm_workspace') AS name")).rows[0].name, null);
      assert.equal((await migrateWorkspace(pool, true)).length, 18);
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
      await query('UPDATE "user" SET "emailVerified"=true WHERE id<>\'outsider\'');
      await query("INSERT INTO tm_join_request(workspace_id,user_id) VALUES ('company','manager'),('company','member'),('company','outsider'),('company','admin2')");
      await save("admin", "members", "manager", { role: "Member" });
      await save("admin", "members", "member", { role: "Member" });
    });

    let project, task;

    await t.test("admin account requests are private, paginated, filterable, and omit auth secrets", async () => {
      await assert.rejects(list("member", "accounts"), rejected(403));
      await assert.rejects(list("manager", "accounts"), rejected(403));
      await assert.rejects(list("outsider", "accounts"), rejected(403));
      await query('INSERT INTO "account" VALUES (\'oauth-secret\',\'outsider\',\'google\',\'never-expose-token\')');
      const pending = await list("admin", "accounts");
      assert.deepEqual(pending.items.map(row => row.id), ["admin2", "outsider"]);
      const outsider = pending.items.find(row => row.id === "outsider");
      assert.equal(outsider.status, "pending");
      assert.equal(outsider.email_verified, false);
      assert.deepEqual(outsider.providers, ["google"]);
      assert.ok(!JSON.stringify(pending).includes("never-expose-token"));
      assert.equal((await list("admin", "accounts", { search: "OUTSIDER@EXAMPLE.TEST" })).items.length, 1);
      const first = await list("admin", "accounts", { limit: 1 });
      const second = await list("admin", "accounts", { limit: 1, cursor: first.nextCursor });
      assert.equal(first.items[0].id, "admin2"); assert.equal(second.items[0].id, "outsider");
      assert.equal(second.nextCursor, null);
      await assert.rejects(list("admin", "accounts", { status: "unknown" }), rejected(400));
      await query("UPDATE tm_membership SET active=false WHERE user_id='member'");
      assert.deepEqual((await list("admin", "accounts", { status: "inactive" })).items.map(row => row.id), ["member"]);
      await query("UPDATE tm_membership SET active=true WHERE user_id='member'");
      await query("DELETE FROM tm_join_request WHERE workspace_id='company' AND user_id='outsider'");
      await bootstrapWorkspace(pool, "outsider", "private-company");
      assert.ok(!(await list("admin", "accounts", { status: "all" })).items.some(row => row.id === "outsider"));
      await query("DELETE FROM tm_audit WHERE workspace_id='private-company'");
      await query("DELETE FROM tm_membership WHERE workspace_id='private-company'");
      await query("DELETE FROM tm_workspace WHERE id='private-company'");
    });

    await t.test("page access respects active membership and company scope in one statement", async () => {
      const accessPool = { query };
      assert.deepEqual(await readWorkspaceAccess(accessPool, "company", "admin"), { role: "Admin", timezone: "Asia/Manila" });
      assert.equal((await readWorkspaceAccess(accessPool, "company", "member")).role, "Member");
      await assert.rejects(readWorkspaceAccess(accessPool, "other-company", "admin"), rejected(403));
      await assert.rejects(readWorkspaceAccess(accessPool, "company", "outsider"), rejected(403));
      await query("UPDATE tm_membership SET active=false WHERE user_id='member'");
      await assert.rejects(readWorkspaceAccess(accessPool, "company", "member"), rejected(403));
      await query("UPDATE tm_membership SET active=true WHERE user_id='member'");
    });
    await t.test("account activation records an audit and cannot overwrite a concurrent approval", async () => {
      const activated = await save("admin", "members", "admin2", { role: "Member", active: true });
      assert.equal(activated.role, "Member");
      assert.ok(!(await list("admin", "accounts")).items.some(row => row.id === "admin2"));
      await assert.rejects(save("admin", "members", "admin2", { role: "Admin", active: true }), rejected(409));
      assert.equal((await query("SELECT role FROM tm_membership WHERE user_id='admin2'")).rows[0].role, "Member");
      assert.equal((await query("SELECT count(*)::int AS count FROM tm_audit WHERE action='member.added' AND target_id='admin2'")).rows[0].count, 1);
      const inactive = await save("admin", "members", "admin2", { role: "Member", active: false, version: activated.version });
      assert.ok((await list("admin", "accounts", { status: "inactive" })).items.some(row => row.id === "admin2"));
      assert.equal((await save("admin", "members", "admin2", { role: "Member", active: true, version: inactive.version })).role, "Member");
      await query("DELETE FROM tm_audit WHERE target_id='admin2'");
      await query("DELETE FROM tm_membership WHERE user_id='admin2'");
    });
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
      project = await save("admin", "projects", null, { name: "Site works" });
      task = await save("admin", "tasks", null, { title: "Inspect site", projectId: project.id, assigneeId: "member", allDayDate: "2026-10-29" });
      assert.equal(task.version, 1);
      assert.equal((await list("member", "tasks")).items.length, 1);
      await assert.rejects(save("member", "tasks", task.id, { version: 1, title: "Change title" }), rejected(403));
      await assert.rejects(save("admin", "tasks", null, { title: "Forged workspace", projectId: project.id, workspaceId: "other" }), rejected(400));
    });

    await t.test("initial snapshot checks live roles, protects directory emails, and includes over 100 assigned tasks", async () => {
      const snapshotPool = { query };
      await assert.rejects(readWorkspaceSnapshot(snapshotPool, "company", "outsider"), rejected(403));
      await assert.rejects(readWorkspaceSnapshot(snapshotPool, "other-company", "admin"), rejected(403));
      await query(`INSERT INTO tm_task(id,workspace_id,project_id,assignee_id,title,created_by)
        SELECT gen_random_uuid(),'company',$1,'member','Snapshot bulk '||n,'admin' FROM generate_series(1,105) n`, [project.id]);
      const adminSnapshot = await readWorkspaceSnapshot(snapshotPool, "company", "admin");
      const memberSnapshot = await readWorkspaceSnapshot(snapshotPool, "company", "member");
      const managerSnapshot = await readWorkspaceSnapshot(snapshotPool, "company", "manager");
      assert.equal(adminSnapshot.workspace.viewer.role, "Admin");
      assert.equal(adminSnapshot.members.find(row => row.user_id === "admin").email, "admin@example.test");
      assert.ok(memberSnapshot.members.every(row => !Object.hasOwn(row, "email") && !Object.hasOwn(row, "version")));
      assert.ok(managerSnapshot.members.every(row => !Object.hasOwn(row, "email")));
      assert.ok(memberSnapshot.tasks.length > 100);
      assert.ok(memberSnapshot.tasks.every(row => row.assignee_id === "member" && row.workspace_id === "company"));
      assert.ok(memberSnapshot.projects.every(row => row.workspace_id === "company"));
      assert.equal(memberSnapshot.tasks.find(row => row.id === task.id).all_day_date, "2026-10-29");
      await query("UPDATE tm_membership SET active=false WHERE user_id='member'");
      await assert.rejects(readWorkspaceSnapshot(snapshotPool, "company", "member"), rejected(403));
      await query("UPDATE tm_membership SET active=true WHERE user_id='member'");
      await query("DELETE FROM tm_task WHERE project_id=$1 AND title LIKE 'Snapshot bulk %'", [project.id]);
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
        save("admin", "tasks", task.id, { version: 1, status: "On Hold" }),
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

    await t.test("archive filters, role restrictions, restoration and stale versions preserve history", async () => {
      const before = (await query("SELECT count(*)::int AS count FROM tm_activity WHERE task_id=$1", [task.id])).rows[0].count;
      task = await save("admin", "tasks", task.id, { version: task.version, archived: true });
      assert.ok((await list("admin", "tasks", { archived: "true" })).items.some(row => row.id === task.id));
      assert.ok(!(await list("admin", "tasks", { archived: "false" })).items.some(row => row.id === task.id));
      await assert.rejects(list("member", "tasks", { archived: "true" }), rejected(403));
      await assert.rejects(list("admin", "tasks", { archived: "invalid" }), rejected(400));
      await assert.rejects(save("member", "tasks", task.id, { version: task.version, archived: false }), rejected(403));
      await assert.rejects(save("admin", "tasks", task.id, { version: task.version - 1, archived: false }), rejected(409));
      task = await save("admin", "tasks", task.id, { version: task.version, archived: false });
      assert.equal(task.archived_at, null);
      assert.ok(!(await list("admin", "tasks", { archived: "true" })).items.some(row => row.id === task.id));
      assert.equal((await query("SELECT count(*)::int AS count FROM tm_activity WHERE task_id=$1", [task.id])).rows[0].count, before + 2);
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

    await t.test("subtasks persist with versioned history and members can change completion only", async () => {
      let item = await save("admin", "tasks", null, { title: "Checklist", projectId: project.id, assigneeId: "member", subtasks: [{ id: "step-1", title: " Inspect equipment ", done: false }, { id: "step-2", title: "Submit report", done: false }] });
      assert.equal(item.subtasks[0].title, "Inspect equipment");
      assert.equal((await readWorkspaceSnapshot({ query }, "company", "member")).tasks.find(row => row.id === item.id).subtasks.length, 2);
      const checked = item.subtasks.map(row => ({ ...row, done: true }));
      for (const subtasks of [[], checked.slice(1), [...checked].reverse(), [...checked, { id: "new", title: "New", done: false }], checked.map(row => ({ ...row, title: "Renamed" }))]) {
        await assert.rejects(save("member", "tasks", item.id, { version: item.version, subtasks }), rejected(403));
      }
      await assert.rejects(save("manager", "tasks", item.id, { version: item.version, subtasks: checked }), rejected(404));
      for (const subtasks of [null, {}, [{ id: "x", title: " ", done: false }], [{ id: "x", title: "x".repeat(201), done: false }], [{ id: "x", title: "x", done: "false" }], [checked[0], checked[0]], Array.from({ length: 51 }, (_, i) => ({ id: `step-${i}`, title: "x", done: false }))]) {
        await assert.rejects(save("admin", "tasks", item.id, { version: item.version, subtasks }), rejected(400));
      }
      const oldVersion = item.version;
      item = await save("member", "tasks", item.id, { version: item.version, subtasks: checked });
      assert.equal(item.status, "Done", "Checking every subtask completes the parent atomically");
      assert.ok(item.completed_at);
      assert.ok(item.subtasks.every(row => row.done));
      await assert.rejects(save("admin", "tasks", item.id, { version: oldVersion, subtasks: [] }), rejected(409));
      const history = (await query("SELECT * FROM tm_activity WHERE task_id=$1 ORDER BY id", [item.id])).rows;
      assert.equal(history.length, 2); assert.equal(history[1].actor_id, "member");
      assert.equal(history[1].before_value.subtasks[0].done, false); assert.equal(history[1].after_value.subtasks[0].done, true);
      item = await save("admin", "tasks", item.id, { version: item.version, description: "Unrelated edit" });
      assert.deepEqual(item.subtasks, checked);
      item=await save("member","tasks",item.id,{version:item.version,subtasks:checked.map((row,index)=>({...row,done:index!==0}))});
      assert.equal(item.status,"In progress");assert.equal(item.completed_at,null);
      item=await save("member","tasks",item.id,{version:item.version,subtasks:checked.map(row=>({...row,done:false}))});
      assert.notEqual(item.status,"Done");
      await query("DELETE FROM tm_activity WHERE task_id=$1", [item.id]);
      await query("DELETE FROM tm_task WHERE id=$1", [item.id]);
      const checkedCreation=await save("member","tasks",null,{title:"Created with completed checklist",status:"To do",subtasks:[{id:"new-child",title:"Ready",done:true}]});
      assert.equal(checkedCreation.status,"Done");assert.equal(checkedCreation.assignee_id,"member");assert.ok(checkedCreation.completed_at);
      await query("DELETE FROM tm_activity WHERE task_id=$1",[checkedCreation.id]);await query("DELETE FROM tm_task WHERE id=$1",[checkedCreation.id]);
    });

    await t.test("standalone tasks accept None and validate a single end date without losing tenant scope", async () => {
      let row = await save("admin", "tasks", null, { title: "Standalone range", assigneeId: "member", allDayDate: "2026-12-10", endDate: "2026-12-12" });
      assert.equal(row.project_id, null); assert.equal(row.status, "To do");
      assert.equal(String(row.due_date), "2026-12-12");
      assert.ok((await list("member", "tasks")).items.some(item => item.id === row.id));
      await assert.rejects(save("admin", "tasks", row.id, { version: row.version, endDate: "2026-12-09" }), rejected(400));
      await assert.rejects(save("admin", "tasks", row.id, { version: row.version, projectId: "11111111-1111-4111-8111-111111111111" }), rejected(400));
      await assert.rejects(save("member", "tasks", row.id, { version: row.version, projectId: null }), rejected(403));
      const standaloneProject = await save("admin", "projects", null, { name: "Optional project fixture" });
      row = await save("admin", "tasks", row.id, { version: row.version, projectId: standaloneProject.id });
      row = await save("admin", "tasks", row.id, { version: row.version, projectId: null });
      assert.equal(row.project_id, null);
      row = await save("admin", "tasks", row.id, { version: row.version, allDayDate: null, scheduledStart: "2026-12-10T01:00:00Z", scheduledEnd: "2026-12-11T02:00:00Z", endDate: "2026-12-11" });
      await assert.rejects(save("admin", "tasks", row.id, { version: row.version, endDate: "2026-12-12" }), rejected(400));
      await assert.rejects(save("admin", "tasks", row.id, { version: row.version, endDate: null }), rejected(400));
      const unchanged = await save("admin", "tasks", row.id, { version: row.version, title: "Metadata only" });
      assert.equal(String(unchanged.due_date), "2026-12-11"); assert.equal(unchanged.project_id, null);
      await query("DELETE FROM tm_activity WHERE task_id=$1", [row.id]); await query("DELETE FROM tm_task WHERE id=$1", [row.id]);
      await query("DELETE FROM tm_project WHERE id=$1", [standaloneProject.id]);
    });

    await t.test("task presentation validates colors and structured descriptions without changing member edit rights", async () => {
      const doc = {type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Important",marks:[{type:"bold"}]}]},{type:"bulletList",content:[{type:"listItem",content:[{type:"paragraph",content:[{type:"text",text:"Follow up"}]}]}]}]};
      const row = await save("admin", "tasks", null, {title:"Rich notes",color:"purple",descriptionDoc:doc,description:"untrusted plain text",assigneeId:"member"});
      assert.equal(row.color,"purple");assert.equal(row.description,"Important\nFollow up");assert.deepEqual(row.description_doc,doc);
      for(const body of [{color:"#ffzzzz"},{descriptionDoc:{type:"doc",content:[{type:"image",attrs:{src:"javascript:alert(1)"}}]}},{descriptionDoc:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"X",marks:[{type:"link",attrs:{href:"javascript:alert(1)"}}]}]}]}}])await assert.rejects(save("admin","tasks",row.id,{version:row.version,...body}),rejected(400));
      await assert.rejects(save("member","tasks",row.id,{version:row.version,color:"red"}),rejected(403));

      const done=await save("member","tasks",row.id,{version:row.version,status:"Done"});assert.deepEqual(done.description_doc,doc);assert.equal(done.color,"purple");
      const custom = await save("admin","tasks",row.id,{version:done.version,color:"#19a7ce"});
      assert.equal(custom.color,"#19a7ce");
      for (const color of ["#fff","#12345678","red; background:url(x)","var(--primary)",123]) {
        await assert.rejects(save("admin","tasks",row.id,{version:custom.version,color}),rejected(400));
      }
    });
    await t.test("combined profile edits commit together and reject stale names", async () => {
      const profilePool = { ...pool, query };
      const fields = {displayName:"New name",birthdayMonth:4,birthdayDay:15,shareBirthday:false,version:0};
      await saveUserProfile(profilePool,"manager",fields);
      await assert.rejects(saveUserProfile(profilePool,"manager",{...fields,displayName:"Stale",birthdayDay:14}),rejected(409));
      const row = (await query(`SELECT name,birthday_day FROM "user" JOIN tm_user_profile p ON p.user_id=id WHERE id='manager'`)).rows[0];
      assert.deepEqual(row,{name:"New name",birthday_day:15});
    });

    await t.test("birthdays expose only shared month/day for active members in the selected company", async () => {
      const profilePool = { ...pool, query };
      assert.equal((await readUserProfile(profilePool,"member")).version,0);
      let profile=await saveUserProfile(profilePool,"member",{birthdayMonth:2,birthdayDay:29,shareBirthday:true,version:0});
      assert.equal(profile.birthday_day,29);
      const own=(await readWorkspaceSnapshot(profilePool,"company","admin")).members.find(person=>person.user_id==="member");assert.equal(own.birthday_month,2);assert.equal(own.birthday_day,29);assert.equal("birthday_year" in own,false);
      await assert.rejects(saveUserProfile(profilePool,"member",{birthdayMonth:2,birthdayDay:30,shareBirthday:true,version:profile.version}),rejected(400));
      await assert.rejects(saveUserProfile(profilePool,"member",{birthdayMonth:1,birthdayDay:1,shareBirthday:true,version:0}),rejected(409));
      await assert.rejects(saveUserProfile(profilePool,"member",{userId:"admin",birthdayMonth:1,birthdayDay:1,shareBirthday:true,version:profile.version}),rejected(400));
      profile=await saveUserProfile(profilePool,"member",{birthdayMonth:2,birthdayDay:29,shareBirthday:false,version:profile.version});
      assert.equal((await readWorkspaceSnapshot(profilePool,"company","admin")).members.find(person=>person.user_id==="member").birthday_month,undefined);
      profile=await saveUserProfile(profilePool,"member",{birthdayMonth:null,birthdayDay:null,shareBirthday:true,version:profile.version});assert.equal(profile.birthday_month,null);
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
      await query("INSERT INTO tm_join_request(workspace_id,user_id) VALUES ('company','admin2')");
      await assert.rejects(save("admin", "members", "admin2", {role:"Admin"}), rejected(409));
      await save("admin", "members", "admin2", { role: "Member" });
      const results = await Promise.allSettled([
        save("admin", "members", "admin2", { version: 1, active: false }),
        save("admin2", "members", "admin", { version: 1, active: false }),
      ]);
      assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
      assert.equal((await query("SELECT count(*)::int AS count FROM tm_membership WHERE workspace_id='company' AND role='Admin' AND active")).rows[0].count, 1);
    });

    await t.test("a Member cannot read or change another assignee's task in the same workspace", async () => {
      await query("INSERT INTO tm_join_request(workspace_id,user_id) VALUES ('other','manager')");
      await save("outsider", "members", "manager", { role: "Member" }, "other");
      const otherTask = (await list("outsider", "tasks", {}, "other")).items[0];
      assert.equal((await list("manager", "tasks", {}, "other")).items.length, 0);
      assert.equal((await list("manager", "activity", {}, "other")).items.length, 0);
      await assert.rejects(save("manager", "tasks", otherTask.id, { version: otherTask.version, status: "Done" }, "other"), rejected(404));
      for (const body of [{ assigneeId: "outsider" }, { assigneeId: null }, { status: "Done" }, { archived: true }]) {
        await assert.rejects(save("manager", "tasks", null, { title: "Forged", ...body }, "other"), rejected(403));
      }
      const own = await save("manager", "tasks", null, { title: "My task", projectId: otherTask.project_id, subtasks: [{ id: "own-step", title: "My step", done: false }] }, "other");
      assert.equal(own.assignee_id, "manager");
      assert.equal(own.created_by, "manager");
      assert.equal(own.status, "To do");
      assert.equal(own.priority, "Low");
      const done = await save("manager", "tasks", own.id, { version: own.version, status: "Done", subtasks: [{ id: "own-step", title: "My step", done: true }] }, "other");
      assert.equal(done.status, "Done");
      await assert.rejects(save("manager", "tasks", own.id, { version: done.version, assigneeId: "outsider" }, "other"), rejected(403));
      const standalone = await save("manager", "tasks", null, { title: "No project" }, "other");
      assert.equal(standalone.project_id, null);
      assert.equal(standalone.assignee_id, "manager");
    });
  } finally { await db.close(); }
});
