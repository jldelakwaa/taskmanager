import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {migrateWorkspace} from './migrate-workspace.mjs';
import {bootstrapWorkspace,mutateRecord,readWorkspaceSnapshot} from '../lib/workspace-store.mjs';
test('project planning validates company scope, dates, WBS and permissions with immutable task events',async()=>{
 const db=await PGlite.create();const statements=[];const query=async(sql,args)=>{statements.push(sql);const result=args===undefined&&sql.includes(';') ? (await db.exec(sql)).at(-1) : await db.query(sql,args);return {rows:result.rows||[],rowCount:result.affectedRows||result.rows?.length||0};};const pool={query,connect:async()=>({query,release(){}})};
 const save=(resource,id,body,user='admin',company='one')=>mutateRecord(pool,company,user,resource,id,body);const rejected=status=>error=>error.status===status;
 try{
 await db.exec(`CREATE TABLE "user"(id text PRIMARY KEY,name text NOT NULL,email text NOT NULL,"emailVerified" boolean NOT NULL DEFAULT true,"createdAt" timestamptz NOT NULL DEFAULT now());CREATE TABLE "account"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id),"providerId" text,"accessToken" text);CREATE TABLE "session"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));INSERT INTO "user"(id,name,email) VALUES('admin','Admin','admin@example.test'),('member','Member','member@example.test'),('other','Other','other@example.test');`);
 await migrateWorkspace(pool,true);await bootstrapWorkspace(pool,'admin','one');await bootstrapWorkspace(pool,'other','two');await query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES('one','member','Member')");
 const regular=await save('projects',null,{name:'Regular'});assert.equal(regular.status,'Planning');assert.equal(regular.construction,true);
 let project=await save('projects',null,{name:'Construction',construction:true,managerId:'member',status:'In progress',startDate:'2026-12-01',targetDate:'2026-12-31',clientName:'Client',siteAddress:'Manila'});
 assert.equal(project.manager_id,'member');assert.equal(project.start_date,'2026-12-01');
 await assert.rejects(save('projects',project.id,{version:project.version,managerId:'other'}),rejected(400));await assert.rejects(save('projects',project.id,{version:project.version,targetDate:'2026-11-30'}),rejected(400));await assert.rejects(save('projects',project.id,{version:project.version,status:'Done'}),rejected(400));await assert.rejects(save('projects',project.id,{version:project.version,name:'No'},'member'),rejected(403));
 let task=await save('tasks',null,{title:'Excavation',projectId:project.id,assigneeId:'member',phase:'Site works',wbs:'1.2',allDayDate:'2026-12-01',endDate:'2026-12-10'});assert.equal(task.phase,'Site works');
 await assert.rejects(save('tasks',null,{title:'Duplicate',projectId:project.id,wbs:'1.2'}),rejected(409));await assert.rejects(save('tasks',null,{title:'Invalid',projectId:project.id,wbs:'a.2'}),rejected(400));const plannedRegular=await save('tasks',null,{title:'Regular',projectId:regular.id,phase:'General works',wbs:'1'});assert.equal(plannedRegular.wbs,'1');await assert.rejects(save('tasks',null,{title:'No project',phase:'General works',wbs:'1'}),rejected(400));const legacy=await save('projects',null,{name:'Legacy',construction:false});const legacyTask=await save('tasks',null,{title:'Legacy planning',projectId:legacy.id,phase:'Site works',wbs:'1'});assert.equal(legacyTask.phase,'Site works');assert.equal((await query('SELECT construction FROM tm_project WHERE id=$1',[legacy.id])).rows[0].construction,false);await assert.rejects(save('tasks',task.id,{version:task.version,wbs:'1.3'},'member'),rejected(403));await assert.rejects(save('tasks',null,{title:'Own WBS',projectId:project.id,wbs:'3'},'member'),rejected(403));
 const progressStart=statements.length;task=await save('tasks',task.id,{version:task.version,status:'Done'},'member');const progressSql=statements.slice(progressStart);assert.ok(progressSql.some(sql=>/tm_workspace.*FOR SHARE/.test(sql)));assert.ok(progressSql.some(sql=>/FROM tm_task.*FOR UPDATE/.test(sql)));assert.equal(progressSql.some(sql=>/SELECT.*FROM tm_project/.test(sql)),false);assert.ok(progressSql.length<=7);assert.equal(task.wbs,'1.2');const event=(await query('SELECT after_value FROM tm_activity WHERE task_id=$1 ORDER BY id DESC LIMIT 1',[task.id])).rows[0].after_value;assert.equal(event.phase,'Site works');assert.equal(event.wbs,'1.2');
 project=await save('projects',project.id,{version:project.version,status:'On hold'});assert.equal(project.status,'On hold');assert.equal((await query('SELECT status FROM tm_task WHERE id=$1',[task.id])).rows[0].status,'Done');
 const snapshot=await readWorkspaceSnapshot(pool,'one','admin',{month:'2026-12'});assert.equal(snapshot.projects.find(row=>row.id===project.id).client_name,'Client');assert.equal(snapshot.tasks.find(row=>row.id===task.id).wbs,'1.2');
 await query("UPDATE tm_membership SET active=false WHERE workspace_id='one' AND user_id='member'");project=await save('projects',project.id,{version:project.version,clientName:'Updated client'});assert.equal(project.manager_id,'member');await assert.rejects(save('projects',regular.id,{version:regular.version,managerId:'member'}),rejected(400));
 const second=await save('tasks',null,{title:'Next task',projectId:project.id});
 assert.equal(second.wbs,'2');
 const move={moveTask:{from:1,to:0,count:2,id:second.id,target:task.id,version:second.version,targetVersion:task.version}};
 await assert.rejects(save('projects',project.id,move,'member'),rejected(403));
 const ordered=await save('projects',project.id,move);
 assert.equal(ordered.find(row=>row.id===task.id).wbs,'2');
 assert.equal(ordered.find(row=>row.id===second.id).wbs,'1');
 await assert.rejects(save('projects',project.id,move),rejected(409));
 assert.equal((await query("SELECT before_value->>'wbs' AS previous FROM tm_activity WHERE task_id=$1 AND after_value->>'wbs'='2' AND event_type='task.updated'",[task.id])).rows[0].previous,'1.2');
 const history=(await query('SELECT count(*)::int AS n FROM tm_activity')).rows[0].n;await assert.rejects(save('projects',project.id,{version:1,status:'Completed'}),rejected(409));assert.equal((await query('SELECT count(*)::int AS n FROM tm_activity')).rows[0].n,history);
 }finally{await db.close();}
});
