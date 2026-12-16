import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace, mutateRecord, readWorkspaceSnapshot, readTask, listRecords } from "../lib/workspace-store.mjs";
import { readNotifications, updateNotifications } from "../lib/notification-store.mjs";

test("monthly loading, summaries and private notifications",async t => {
  const db=await PGlite.create();let queue=Promise.resolve();
  const query=async(sql,args) => {const result=args===undefined && sql.includes(";") ? (await db.exec(sql)).at(-1) : await db.query(sql,args);return {rows:result.rows || [],rowCount:result.affectedRows || result.rows?.length || 0};};
  const pool={query,connect:async() => {const previous=queue;let release;queue=new Promise(resolve => release=resolve);await previous;return {query,release};}};
  const save=(user,id,body,company="one") => mutateRecord(pool,company,user,"tasks",id,body);
  const reject=code => error => error.status===code;
  try {
    await db.exec(`CREATE TABLE "user"(id text PRIMARY KEY,name text NOT NULL,email text NOT NULL,"emailVerified" boolean NOT NULL DEFAULT true,"createdAt" timestamptz NOT NULL DEFAULT now());
      CREATE TABLE "account"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id),"providerId" text,"accessToken" text);
      CREATE TABLE "session"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));
      INSERT INTO "user"(id,name,email) VALUES('admin','Admin','admin@example.test'),('member','Member','member@example.test'),('other','Other','other@example.test');`);
    await migrateWorkspace(pool,true);await bootstrapWorkspace(pool,"admin","one");await bootstrapWorkspace(pool,"other","two");
    await query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES('one','member','Member'),('two','member','Member')");
    let current;
    await t.test("bounded snapshots include old unfinished and cross-month work without old completed payloads",async() => {
      const old=await save("admin",null,{title:"Old completed",allDayDate:"2020-01-01",endDate:"2020-01-01",status:"Done"});
      const carry=await save("admin",null,{title:"Old unfinished",allDayDate:"2020-01-01",endDate:"2020-01-01"});
      const future=await save("admin",null,{title:"Future",allDayDate:"2030-01-01",endDate:"2030-01-01",status:"Done"});
      const span=await save("admin",null,{title:"Span",allDayDate:"2026-11-28",endDate:"2026-12-03",status:"Done"});
      current=await save("admin",null,{title:"Current",assigneeId:"member",allDayDate:"2026-12-16",endDate:"2026-12-16"});
      const unscheduled=await save("admin",null,{title:"Unscheduled"});
      const snapshot=await readWorkspaceSnapshot(pool,"one","admin",{month:"2026-12"});
      assert.equal(snapshot.period.month,"2026-12");assert.equal(snapshot.tasks.some(row => row.id===old.id),false);assert.equal(snapshot.tasks.some(row => row.id===future.id),false);
      for(const task of [carry,span,current,unscheduled]) assert.equal(snapshot.tasks.some(row => row.id===task.id),true);
      assert.equal(snapshot.summary.total,4);assert.equal(snapshot.summary.completed,1);assert.equal(snapshot.summary.members.member.total,1);
      const member=await readWorkspaceSnapshot(pool,"one","member",{month:"2026-12"});assert.deepEqual(member.tasks.map(row => row.id),[current.id]);assert.equal(member.summary.total,1);
      const history=await readWorkspaceSnapshot(pool,"one","admin",{month:"2020-01"});assert.equal(history.tasks.some(row => row.id===old.id),true);
      await assert.rejects(readWorkspaceSnapshot(pool,"one","admin",{month:"2026-13"}),reject(400));
      assert.equal((await readTask(pool,"one","member",current.id)).id,current.id);await assert.rejects(readTask(pool,"two","member",current.id),reject(404));await assert.rejects(readTask(pool,"one","member",old.id),reject(404));
      const midnight=await save("admin",null,{title:"Midnight boundary",status:"Done",scheduledStart:"2026-12-31T15:00:00Z",scheduledEnd:"2026-12-31T16:00:00Z"});
      const january=await readWorkspaceSnapshot(pool,"one","admin",{month:"2027-01"});assert.equal(january.summary.completed,0);assert.equal(january.tasks.some(row => row.id===midnight.id),true,"padding still supplies adjacent-month calendar cells");
    });
    await t.test("project lists include full history with pagination and enforce company/admin scope",async() => {
      const project=await mutateRecord(pool,"one","admin","projects",null,{name:"Project history"});
      const otherProject=await mutateRecord(pool,"one","admin","projects",null,{name:"Other project"});
      await query(`INSERT INTO tm_task(id,workspace_id,project_id,title,status,priority,all_day_date,due_date,completed_at,created_by) SELECT md5('project-page-' || n)::uuid,'one',$1,'Project row ' || n,'Done','Low','2000-01-01','2000-01-01',now(),'admin' FROM generate_series(1,102) n`,[project.id]);
      await save("admin",null,{title:"Other project record",projectId:otherProject.id});
      await save("admin",null,{title:"Archived history",projectId:project.id,archived:true});
      const first=await listRecords(pool,"one","admin","tasks",{project:project.id,limit:"100"});assert.equal(first.items.length,100);assert.ok(first.items.every(row=>row.project_id===project.id && !row.archived_at));assert.ok(first.nextCursor);
      const next=await listRecords(pool,"one","admin","tasks",{project:project.id,limit:"100",cursor:first.nextCursor});assert.equal(next.items.length,2);assert.equal(next.nextCursor,null);assert.equal(new Set([...first.items,...next.items].map(row=>row.id)).size,102);
      const overdue=await save("admin",null,{title:"Earlier overdue project work",projectId:project.id,allDayDate:"2001-01-01",endDate:"2001-01-02"});
      const snapshot=await readWorkspaceSnapshot(pool,"one","admin",{month:"2026-12"});assert.deepEqual(snapshot.summary.projects[project.id],{total:103,done:102,overdue:1});
      const future=await readWorkspaceSnapshot(pool,"one","admin",{month:"2099-01"});assert.deepEqual(future.summary.projects[project.id],snapshot.summary.projects[project.id]);
      const privateSummary=await readWorkspaceSnapshot(pool,"one","member",{month:"2026-12"});assert.equal(privateSummary.summary.projects[project.id],undefined,"Member summaries exclude other people's project tasks");
      await save("admin",overdue.id,{version:overdue.version,status:"Done"});assert.deepEqual((await readWorkspaceSnapshot(pool,"one","admin",{month:"2026-12"})).summary.projects[project.id],{total:103,done:103,overdue:0});
      await assert.rejects(listRecords(pool,"one","member","tasks",{project:project.id}),reject(403));
      await assert.rejects(listRecords(pool,"two","other","tasks",{project:project.id}),reject(404));
      await assert.rejects(listRecords(pool,"one","admin","tasks",{project:"invalid"}),reject(400));
      await assert.rejects(listRecords(pool,"one","admin","tasks",{project:project.id,archived:"true"}),reject(400));
    });
    await t.test("notifications are deduplicated, tenant-private and filtered by current task access",async() => {
      let inbox=await readNotifications(pool,"one","member");assert.equal(inbox.items.length,1);assert.equal(inbox.items[0].kind,"assigned");
      const assignment=inbox.items[0];assert.equal((await readNotifications(pool,"two","member")).unread,0);
      await assert.rejects(updateNotifications(pool,"two","member",assignment.id,{read:true}),reject(404));await assert.rejects(updateNotifications(pool,"one","other",assignment.id,{read:true}),reject(403));
      await updateNotifications(pool,"one","member",assignment.id,{read:true});assert.equal((await readNotifications(pool,"one","member")).unread,0);
      current=await save("admin",current.id,{version:current.version,title:"Renamed"});assert.equal((await readNotifications(pool,"one","member")).items.length,1,"title edits do not emit schedule alerts");
      current=await save("admin",current.id,{version:current.version,allDayDate:"2026-12-17",endDate:"2026-12-17"});inbox=await readNotifications(pool,"one","member");assert.equal(inbox.items[0].kind,"rescheduled");assert.equal(inbox.unread,1);
      await updateNotifications(pool,"one","member",undefined,{readAll:true});assert.equal((await readNotifications(pool,"one","member")).unread,0);
      await updateNotifications(pool,"one","member",undefined,{enabled:false});current=await save("admin",current.id,{version:current.version,allDayDate:"2026-12-18",endDate:"2026-12-18"});assert.equal((await readNotifications(pool,"one","member")).items.length,2);
      await updateNotifications(pool,"one","member",undefined,{enabled:true});
      const self=await save("member",null,{title:"Self created"});assert.equal((await readNotifications(pool,"one","member")).items.length,2,"own task creation does not notify self");
      current=await save("admin",current.id,{version:current.version,assigneeId:"admin"});assert.equal((await readNotifications(pool,"one","member")).items.length,0,"former assignee cannot see task titles in the inbox");
      assert.equal((await readTask(pool,"one","member",self.id)).id,self.id);
      await assert.rejects(updateNotifications(pool,"one","member",undefined,{enabled:"yes"}),reject(400));
    });
    await t.test("opt-in due reminders are idempotent and disappear when access is removed",async() => {
      const today=(await query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date::text AS day")).rows[0].day;
      await save("member",null,{title:"Due reminder",allDayDate:today,endDate:today});
      assert.equal((await readNotifications(pool,"one","member")).items.length,0);
      await updateNotifications(pool,"one","member",undefined,{enabled:true,dueReminders:true});
      const first=await readNotifications(pool,"one","member"),second=await readNotifications(pool,"one","member");assert.equal(first.items.filter(row => row.kind==="due").length,1);assert.equal(second.items.length,first.items.length);
      await query("UPDATE tm_membership SET active=false WHERE workspace_id='one' AND user_id='member'");await assert.rejects(readNotifications(pool,"one","member"),reject(403));
    });
  } finally {await db.close();}
});
