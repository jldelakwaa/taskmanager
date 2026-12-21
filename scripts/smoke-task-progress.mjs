import { pickTaskDates } from "./pick-task-dates.mjs";
import { officialHolidays } from "../lib/ph-holidays.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { chromium } from "playwright";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace } from "../lib/workspace-store.mjs";

// Full browser -> Next.js -> Better Auth -> pg -> ephemeral PostgreSQL flow.
// Never load .env or use production credentials. Build first with pnpm build.
const db = await PGlite.create();
mkdirSync(".artifacts", { recursive: true });
const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 10 });
let child, browser, pool;
try {
  await socket.start();
  const reservation = createServer(); reservation.listen(0, "127.0.0.1"); await once(reservation, "listening");
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  Object.assign(process.env, { DATABASE_URL: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`,
    DATABASE_POOL_MAX: "1", DATABASE_SSL_CA: "", DATABASE_SSL_CA_FILE: "", BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"), BETTER_AUTH_URL: origin,
    GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", RESEND_API_KEY: "", AUTH_EMAIL_FROM: "", WORKSPACE_ID: "smoke-company", ADMIN_USER_IDS: "" });
  const { betterAuth } = await import("better-auth");
  const { getMigrations } = await import("better-auth/db/migration");
  const { authOptions, pool: authPool } = await import("../lib/auth-options.mjs"); pool = authPool;
  await (await getMigrations(authOptions)).runMigrations();
  await migrateWorkspace(pool, true);
  const auth = betterAuth({ ...authOptions, emailAndPassword: { ...authOptions.emailAndPassword, autoSignIn: false }, logger: { disabled: true } });
  const password = randomBytes(24).toString("base64url");
  const admin = (await auth.api.signUpEmail({ body: { name: "Seed Admin", email: "admin@example.test", password } })).user;
  const member = (await auth.api.signUpEmail({ body: { name: "Seed Member", email: "member@example.test", password } })).user;
  await bootstrapWorkspace(pool, admin.id, "smoke-company");
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id IN ($1,$2)',[admin.id,member.id]);
  await pool.query("INSERT INTO tm_join_request(workspace_id,user_id) VALUES ('smoke-company',$1)",[member.id]);

  child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: process.cwd(), env: { ...process.env, NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  child.stdout.resume(); child.stderr.resume();
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(`${origin}/api/auth/get-session`)).ok) break; } catch {}
    if (attempt > 100 || child.exitCode !== null) throw new Error("The isolated app server did not start. Run pnpm build first.");
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_CHANNEL === "chromium" ? {} : { channel: "msedge" }), headless: true });
  const adminContext = await browser.newContext({extraHTTPHeaders:{"X-Company-ID":"smoke-company"}}); const memberContext = await browser.newContext({extraHTTPHeaders:{"X-Company-ID":"smoke-company"}});
  await adminContext.addInitScript(() => localStorage.setItem("coliconstruct-task-preview-v1", JSON.stringify([{ id: "browser-only", title: "Browser sample", description: "", status: "To do", priority: "Low", assignee: "alex", project: "Engineering", date: "2026-10-29", time: "" }])));
  let holidayOffline = false;
  let holidayAnnouncement = false;
  const holidayReads = [];
  for (const context of [adminContext, memberContext]) await context.route("**/api/holidays?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    holidayReads.push(route.request().url());
    if (holidayOffline) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Offline holiday source" }) });
    if (params.get("refresh") === "1") holidayAnnouncement = true;
    const year = Number(params.get("year"));
    const source = "https://www.officeholidays.com/countries/philippines";
    const extras = year === 2026 ? [
      { id: "fixture-local", date: "2026-12-26", name: "Local planning day", kind: "local", scope: "Cebu City", tentative: false, source },
      { id: "fixture-extra", date: "2026-12-25", name: "Community reminder", kind: "observance", scope: "Observance", tentative: false, source },
      { id: "fixture-observance", date: "2026-12-27", name: "Community observance", kind: "observance", scope: "Observance", tentative: false, source },
      ...(holidayAnnouncement ? [{ id: "fixture-announcement", date: "2026-12-29", name: "New holiday announcement", kind: "local", scope: "Cebu City", tentative: false, source }] : []),
    ] : [];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ year, holidays: [...officialHolidays(year), ...extras], checkedAt: "2026-12-11T09:00:00Z", stale: false, coverage: true, sources: [source], liveSources: [source] }) });
  });
  const adminPage = await adminContext.newPage(); const memberPage = await memberContext.newPage();
  const errors = []; for (const page of [adminPage, memberPage]) {
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error" && /hydrat/i.test(message.text())) errors.push(message.text()); });
  }
  async function login(page, email) {
    await page.goto(`${origin}/sign-in`);
    await page.locator('input[name="email"]').fill(email); await page.locator('input[name="password"]').fill(password);
    await page.locator('button[type="submit"]').click(); await page.waitForURL(url => ["/admin", "/tasks", "/companies"].includes(url.pathname));
    if (email === member.email) await page.goto(`${origin}/dashboard`);
  }

  await pool.query("UPDATE tm_membership SET role='Member',active=true WHERE workspace_id='smoke-company' AND user_id=$1",[member.id]);
  await pool.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES('smoke-company',$1,'Member',true) ON CONFLICT(workspace_id,user_id) DO UPDATE SET active=true",[member.id]);
  await login(adminPage,admin.email);

  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const create=async(resource,data)=>{const response=await adminPage.request.post(`${origin}/api/workspace/${resource}`,{headers:{Origin:origin},data});assert.equal(response.status(),201);return response.json();};const project=await create("projects",{name:"Progress queue"});
  const a=await create("tasks",{projectId:project.id,title:"Fast A",allDayDate:today,endDate:today,assigneeId:member.id}),b=await create("tasks",{projectId:project.id,title:"Fast B",allDayDate:today,endDate:today,assigneeId:member.id}),c=await create("tasks",{projectId:project.id,title:"Checklist",allDayDate:today,endDate:today,assigneeId:member.id,subtasks:[1,2,3,4].map(n=>({id:`step-${n}`,title:`Step ${n}`,done:false}))});
  await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Progress queue",exact:true}).click();const table=adminPage.getByRole("region",{name:"Tasks table for Progress queue",exact:true});await table.getByRole("checkbox",{name:"Complete task Fast A",exact:true}).waitFor();

  assert.equal(await adminPage.getByRole('button',{name:'Project',exact:true}).count(),1);assert.equal(await adminPage.getByRole('button',{name:'New project',exact:true}).count(),0);assert.equal(await adminPage.getByLabel('Project progress',{exact:true}).count(),0);
  for(const dismiss of ['Escape','Close']){await adminPage.getByRole('button',{name:'Project',exact:true}).click();const creation=adminPage.getByRole('dialog',{name:'Create a project',exact:true});await creation.waitFor();if(dismiss==='Escape')await adminPage.keyboard.press('Escape');else await creation.getByRole('button',{name:/^Close /}).click();await creation.waitFor({state:'hidden'});await adminPage.waitForFunction(el=>document.activeElement===el,await adminPage.getByRole('button',{name:'Project',exact:true}).elementHandle());}
  await adminPage.getByRole('combobox',{name:'Filter task status for Progress queue',exact:true}).click();for(const name of ['To do','In progress','Done','On Hold'])assert.equal(await adminPage.getByRole('option',{name,exact:true}).locator('svg').count(),1);await adminPage.keyboard.press('Escape');
  for(let n=0;n<2;n++){await table.getByRole('button',{name:'Edit Checklist',exact:true}).click();const untouched=adminPage.getByRole('dialog',{name:'Task details',exact:true});await untouched.getByRole('textbox',{name:'Description',exact:true}).waitFor();await untouched.getByRole('textbox',{name:'Description',exact:true}).focus();await untouched.locator('input[name="title"]').focus();await untouched.getByRole('button',{name:'Close task editor',exact:true}).click();assert.equal(await adminPage.getByRole('button',{name:'Review draft',exact:true}).count(),0);}
  await table.getByRole('button',{name:'Edit Checklist',exact:true}).click();const revert=adminPage.getByRole('dialog',{name:'Task details',exact:true});await revert.locator('input[name="title"]').fill('Temporary title');await revert.locator('input[name="title"]').fill('Checklist');await revert.getByRole('button',{name:'Close task editor',exact:true}).click();assert.equal(await adminPage.getByRole('button',{name:'Review draft',exact:true}).count(),0);
  await adminPage.goto(`${origin}/tasks?view=table`);
  for(const width of [1280,1024,390,320]){
    await adminPage.setViewportSize({width,height:900});const positions=[];
    for(const mode of ['Table','Daily','Calendar']){await adminPage.getByRole('group',{name:'Task view',exact:true}).getByRole('button',{name:mode,exact:true}).click();await adminPage.evaluate(()=>scrollTo(0,0));const controls=adminPage.locator('[data-slot="task-date-controls"]:visible');await controls.waitFor();const box=await controls.locator('[data-period-value]').boundingBox();positions.push(box);assert.equal(box.width,208);assert.equal(box.height,40);assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
    for(const box of positions){assert.ok(Math.abs(box.x-positions[0].x)<=1,`Picker x at ${width}: ${JSON.stringify(positions)}`);assert.ok(Math.abs(box.y-positions[0].y)<=1,`Picker y at ${width}: ${JSON.stringify(positions)}`);}
    await adminPage.screenshot({path:`.artifacts/task-date-alignment-${width}.png`,animations:'disabled'});
  }
  await adminPage.setViewportSize({width:1280,height:900});await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole('button',{name:'Progress queue',exact:true}).click();await table.getByRole('checkbox',{name:'Complete Step 1',exact:true}).waitFor();assert.equal(await table.locator('summary').count(),0);
  console.log('Refresh is unboxed, project controls are compact, untouched/reverted tasks do not create drafts, and Table/Daily/Calendar date pickers retain their size and position at 1280/1024/390/320px.');
  const requests=[];adminPage.on("request",request=>{if(request.method()==="PATCH"&&new URL(request.url()).pathname.startsWith("/api/workspace/tasks/"))requests.push({id:new URL(request.url()).pathname.split("/").pop(),body:request.postDataJSON()});});
  let release;const gate=new Promise(resolve=>release=resolve);const slow=async route=>{await gate;await route.continue();};await adminPage.route("**/api/workspace/tasks/*",slow);
  const firstA=adminPage.waitForRequest(request=>request.method()==="PATCH"&&request.url().endsWith(`/tasks/${a.id}`));await table.getByRole("checkbox",{name:"Complete task Fast A",exact:true}).check();await firstA;assert.equal(await table.getByRole("checkbox",{name:"Reopen task Fast A",exact:true}).isChecked(),true);
  const firstC=adminPage.waitForRequest(request=>request.method()==="PATCH"&&request.url().endsWith(`/tasks/${c.id}`));await table.getByRole("checkbox",{name:"Complete task Fast B",exact:true}).check();await table.getByRole("checkbox",{name:"Complete Step 1",exact:true}).check();await firstC;await table.getByRole("checkbox",{name:"Complete Step 2",exact:true}).check();await table.getByRole("checkbox",{name:"Complete Step 3",exact:true}).check();await table.getByRole("checkbox",{name:"Reopen task Fast A",exact:true}).uncheck();assert.equal(await table.getByRole("checkbox",{name:"Complete task Fast A",exact:true}).isChecked(),false);assert.equal(await table.getByRole("checkbox",{name:"Reopen task Fast B",exact:true}).isChecked(),true);for(const n of [1,2,3])assert.equal(await table.getByRole("checkbox",{name:`Complete Step ${n}`,exact:true}).isChecked(),true);assert.equal(await table.getByRole("checkbox",{name:"Complete Step 4",exact:true}).isEnabled(),true);assert.ok(await table.locator('svg[class*="animate-spin"]').count()>0);
  release();await adminPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table for Progress queue"] input[aria-busy="true"]'));await adminPage.unroute("**/api/workspace/tasks/*",slow);
  const savedA=(await pool.query("SELECT status,version FROM tm_task WHERE id=$1",[a.id])).rows[0],savedB=(await pool.query("SELECT status FROM tm_task WHERE id=$1",[b.id])).rows[0],savedC=(await pool.query("SELECT subtasks FROM tm_task WHERE id=$1",[c.id])).rows[0];assert.equal(savedA.status,"To do");assert.equal(savedA.version,3);assert.equal(savedB.status,"Done");assert.deepEqual(savedC.subtasks.map(item=>item.done),[true,true,true,false]);assert.ok(requests.every(({body})=>Object.keys(body).every(key=>["version","status","subtasks"].includes(key))));assert.equal(requests.filter(request=>request.id===c.id).length,2);
  console.log("Held network responses do not block other checkboxes; rapid sibling checks coalesce, same-task reversals serialize on fresh versions, and all requested states persist.");
  await adminPage.route(`**/api/workspace/tasks/${b.id}`,route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Temporary connection failure"})}),{times:1});await table.getByRole("checkbox",{name:"Reopen task Fast B",exact:true}).uncheck();let failure=adminPage.getByRole("alert").filter({hasText:"Could not save checkbox changes for Fast B"});await failure.waitFor();assert.equal(await table.getByRole("checkbox",{name:"Reopen task Fast B",exact:true}).isChecked(),true);await table.getByRole("checkbox",{name:"Complete task Fast A",exact:true}).check();assert.equal(await table.getByRole("checkbox",{name:"Complete Step 4",exact:true}).isEnabled(),true);
  const latestB=(await pool.query("SELECT version FROM tm_task WHERE id=$1",[b.id])).rows[0];const renamed=await adminPage.request.patch(`${origin}/api/workspace/tasks/${b.id}`,{headers:{Origin:origin},data:{version:latestB.version,title:"Fast B renamed"}});assert.equal(renamed.status(),200);await failure.getByRole("button",{name:"Retry",exact:true}).click();await adminPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table for Progress queue"] input[aria-busy="true"]'));const retriedB=(await pool.query("SELECT title,status FROM tm_task WHERE id=$1",[b.id])).rows[0];assert.equal(retriedB.title,"Fast B renamed");assert.equal(retriedB.status,"To do");assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1",[a.id])).rows[0].status,"Done");
  const latestC=(await pool.query("SELECT version FROM tm_task WHERE id=$1",[c.id])).rows[0];assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${c.id}`,{headers:{Origin:origin},data:{version:latestC.version,title:"Checklist renamed"}})).status(),200);await table.getByRole("checkbox",{name:"Complete Step 4",exact:true}).check();failure=adminPage.getByRole("alert").filter({hasText:"Could not save checkbox changes for Checklist"});await failure.waitFor();assert.equal(await table.getByRole("checkbox",{name:"Complete Step 4",exact:true}).isChecked(),false);await failure.getByRole("button",{name:"Retry",exact:true}).click();await adminPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table for Progress queue"] input[aria-busy="true"]'));assert.equal((await pool.query("SELECT subtasks FROM tm_task WHERE id=$1",[c.id])).rows[0].subtasks.every(item=>item.done),true);
  await table.getByRole("checkbox",{name:"Complete Step 1",exact:true}).uncheck();await adminPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table for Progress queue"] input[aria-busy="true"]'));assert.equal(await table.getByRole("checkbox",{name:"Complete task Checklist renamed",exact:true}).count(),0);assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1",[c.id])).rows[0].status,"In progress");assert.equal(await table.getByRole("row").filter({hasText:"Checklist renamed"}).locator('[data-slot="task-checklist-progress"]').innerText(),"3/4");
  await adminPage.route(`**/api/workspace/tasks/${c.id}`,route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Discard test failure"})}),{times:1});await table.getByRole("checkbox",{name:"Complete Step 1",exact:true}).check();const discarded=adminPage.getByRole("alert").filter({hasText:"Discard test failure"});await discarded.getByRole("button",{name:"Discard",exact:true}).click();assert.equal(await adminPage.getByRole("alert").filter({hasText:"Discard test failure"}).count(),0);assert.equal(await table.getByRole("checkbox",{name:"Complete Step 1",exact:true}).isChecked(),false);
  console.log("503/409 failures roll back unconfirmed UI, leave other tasks available, and Retry reloads canonical metadata before applying only checkbox intents; parent completion and reopening follow the child checks without a parent checkbox.");
  await adminPage.reload();await adminPage.getByRole("button",{name:"Collapse tasks for Progress queue",exact:true}).waitFor();await table.getByRole("checkbox",{name:"Complete task Fast B renamed",exact:true}).waitFor();assert.equal(await table.getByRole("checkbox",{name:"Reopen task Fast A",exact:true}).isChecked(),true);assert.equal(await table.getByRole("checkbox",{name:"Complete Step 1",exact:true}).isChecked(),false);
  await login(memberPage,member.email);await memberPage.goto(`${origin}/tasks?view=table`);const memberTable=memberPage.getByRole("region",{name:"Tasks table",exact:true});assert.equal(await memberTable.locator("summary").count(),0);await memberTable.getByRole("checkbox",{name:"Complete Step 1",exact:true}).check();await memberTable.getByRole("checkbox",{name:"Complete task Fast B renamed",exact:true}).check();await memberPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table"] input[aria-busy="true"]'));assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1",[b.id])).rows[0].status,"Done");assert.equal((await pool.query("SELECT subtasks FROM tm_task WHERE id=$1",[c.id])).rows[0].subtasks[0].done,true);assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1",[c.id])).rows[0].status,"Done");

  const d=await create("tasks",{projectId:project.id,title:"Edit while saving",allDayDate:today,endDate:today,assigneeId:member.id,subtasks:[1,2].map(n=>({id:`edit-${n}`,title:`Edit step ${n}`,done:false}))});
  await adminPage.reload();await adminPage.getByRole("button",{name:"Collapse tasks for Progress queue",exact:true}).waitFor();await table.getByRole("checkbox",{name:"Complete Edit step 1",exact:true}).waitFor();
  let releaseEdit;const editGate=new Promise(resolve=>releaseEdit=resolve);let held=false;
  const holdEdit=async route=>{if(route.request().method()==="PATCH"&&!held){held=true;await editGate;}await route.continue();};await adminPage.route(`**/api/workspace/tasks/${d.id}`,holdEdit);
  await table.getByRole("checkbox",{name:"Complete Edit step 1",exact:true}).check();
  await table.getByRole("button",{name:"Edit Edit while saving",exact:true}).click();
  let dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});await dialog.waitFor();assert.equal(await dialog.getByRole("checkbox",{name:"Complete subtask 1: Edit step 1",exact:true}).isChecked(),true);
  assert.equal(await adminPage.getByText("This task is still saving its progress. Try again shortly.",{exact:true}).count(),0);
  await dialog.locator('input[name="title"]').fill("Edited before checkbox response");await dialog.getByRole("checkbox",{name:"Complete subtask 2: Edit step 2",exact:true}).check();await dialog.getByRole("button",{name:"Save",exact:true}).click();await dialog.getByRole("button",{name:"Saving…",exact:true}).waitFor();assert.equal(held,true);
  releaseEdit();await dialog.waitFor({state:"hidden"});await adminPage.unroute(`**/api/workspace/tasks/${d.id}`,holdEdit);
  let savedD=(await pool.query("SELECT title,subtasks,status,version FROM tm_task WHERE id=$1",[d.id])).rows[0];assert.equal(savedD.title,"Edited before checkbox response");assert.equal(savedD.status,"Done");assert.deepEqual(savedD.subtasks.map(item=>item.done),[true,true]);assert.equal(savedD.version,3);
  await table.getByRole("button",{name:"Edit Edited before checkbox response",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});await dialog.waitFor();await dialog.locator('input[name="title"]').fill("Draft must survive conflict");
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${d.id}`,{headers:{Origin:origin},data:{version:savedD.version,title:"Another user edited this"}})).status(),200);await dialog.getByRole("button",{name:"Save",exact:true}).click();await dialog.getByRole("button",{name:"Reload latest task",exact:true}).waitFor();assert.equal(await dialog.locator('input[name="title"]').inputValue(),"Draft must survive conflict");await dialog.getByRole("button",{name:"Reload latest task",exact:true}).click();await dialog.waitFor({state:"hidden"});
  await table.getByRole("button",{name:"Edit Another user edited this",exact:true}).waitFor();
  let releaseFailure;const failureGate=new Promise(resolve=>releaseFailure=resolve);await adminPage.route(`**/api/workspace/tasks/${d.id}`,async route=>{await failureGate;return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Queued edit connection failure"})});},{times:1});
  await table.getByRole("checkbox",{name:"Complete Edit step 1",exact:true}).uncheck();await table.getByRole("button",{name:"Edit Another user edited this",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});await dialog.waitFor();await dialog.locator('input[name="title"]').fill("Retained after connection failure");await dialog.getByRole("button",{name:"Save",exact:true}).click();releaseFailure();await dialog.getByRole("button",{name:"Retry",exact:true}).waitFor();assert.equal(await dialog.locator('input[name="title"]').inputValue(),"Retained after connection failure");await dialog.getByRole("button",{name:"Retry",exact:true}).click();await dialog.getByRole("button",{name:"Retry",exact:true}).waitFor({state:"hidden"});await dialog.getByRole("button",{name:"Save",exact:true}).click();await dialog.waitFor({state:"hidden"});
  savedD=(await pool.query("SELECT title,subtasks,status FROM tm_task WHERE id=$1",[d.id])).rows[0];assert.equal(savedD.title,"Retained after connection failure");assert.deepEqual(savedD.subtasks.map(item=>item.done),[false,true]);assert.equal(savedD.status,"In progress");
  console.log("Details open with pending checks; Save waits quietly and preserves metadata plus checklist edits. External conflicts keep the editor open, and real failures recover through in-dialog Retry without losing the form.");

  await adminContext.setOffline(true);await table.getByRole("checkbox",{name:"Complete Edit step 1",exact:true}).check();await adminPage.getByText("Offline · Changes saved on this device",{exact:true}).waitFor({state:'attached'});
  assert.equal(await table.getByRole("checkbox",{name:"Complete Edit step 1",exact:true}).getAttribute("aria-busy"),"true");assert.equal(await table.getByRole("checkbox",{name:"Complete Edit step 2",exact:true}).getAttribute("aria-busy"),"false");assert.ok(await table.locator('[data-slot="checkbox-saving"] svg[class*="animate-spin"]').count()>0);
  const journal=await adminPage.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('coliconstruct-progress-v1:')).flatMap(key=>JSON.parse(localStorage.getItem(key))));assert.equal(journal.length,1);assert.deepEqual(journal[0].checks,{'edit-1':true});
  await adminPage.screenshot({path:'.artifacts/offline-checkbox-pending.png'});await adminPage.setViewportSize({width:320,height:844});await adminPage.evaluate(()=>{localStorage.setItem('coliconstruct-theme','dark');window.dispatchEvent(new StorageEvent('storage',{key:'coliconstruct-theme',newValue:'dark'}));});await adminPage.locator('.workspace-app[data-theme=dark]').waitFor();await table.getByRole('checkbox',{name:'Complete Edit step 1',exact:true}).scrollIntoViewIfNeeded();assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await adminPage.screenshot({path:'.artifacts/offline-checkbox-pending-dark-320.png',animations:'disabled'});await adminPage.close();await adminContext.setOffline(false);
  const recoveryPage=await adminContext.newPage();recoveryPage.on('pageerror',error=>errors.push(error.message));
  let releaseRecovery;const recoveryGate=new Promise(resolve=>releaseRecovery=resolve);let recoveringWrites=0;
  await recoveryPage.route(`**/api/workspace/tasks/${d.id}`,async route=>{if(route.request().method()==='PATCH'){recoveringWrites++;await recoveryGate;}await route.continue();});
  const beforeRecovery=(await pool.query('SELECT version FROM tm_task WHERE id=$1',[d.id])).rows[0];assert.equal((await recoveryPage.request.patch(`${origin}/api/workspace/tasks/${d.id}`,{headers:{Origin:origin},data:{version:beforeRecovery.version,title:'Renamed while disconnected'}})).status(),200);
  const recoveredWrite=recoveryPage.waitForRequest(request=>request.method()==='PATCH'&&request.url().endsWith(`/tasks/${d.id}`));await recoveryPage.goto(`${origin}/admin/projects`);await recoveredWrite;await recoveryPage.getByRole('button',{name:'Progress queue',exact:true}).click();const recoveredTable=recoveryPage.getByRole('region',{name:'Tasks table for Progress queue',exact:true});await recoveredTable.getByRole('button',{name:'Edit Renamed while disconnected',exact:true}).waitFor();assert.equal(await recoveredTable.getByRole('checkbox',{name:'Complete Edit step 1',exact:true}).getAttribute('aria-busy'),'true');
  const peer=await adminContext.newPage();let duplicateWrites=0;peer.on('request',request=>{if(request.method()==='PATCH'&&request.url().endsWith(`/tasks/${d.id}`))duplicateWrites++;});await peer.goto(`${origin}/admin/projects`);await peer.getByRole('button',{name:'Progress queue',exact:true}).click();await peer.getByRole('checkbox',{name:'Complete Edit step 1',exact:true}).waitFor();assert.equal(await peer.getByRole('checkbox',{name:'Complete Edit step 1',exact:true}).isChecked(),false);assert.equal(duplicateWrites,0);await peer.close();
  releaseRecovery();await recoveryPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table for Progress queue"] input[aria-busy="true"]'));assert.equal(recoveringWrites,1);assert.equal((await pool.query('SELECT title,status FROM tm_task WHERE id=$1',[d.id])).rows[0].title,'Renamed while disconnected');assert.equal((await pool.query('SELECT status FROM tm_task WHERE id=$1',[d.id])).rows[0].status,'Done');assert.equal(await recoveryPage.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('coliconstruct-progress-v1:')).length),0);
  await recoveryPage.goto(origin+'/tasks?view=table');await recoveryPage.getByRole('button',{name:'Add task',exact:true}).click();const newForm=recoveryPage.getByRole('dialog',{name:'Create a task',exact:true});await newForm.locator('input[name="title"]').fill('Temporary task');await newForm.getByRole('button',{name:'Close task editor'}).click();
  assert.equal(await recoveryPage.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('coliconstruct-task-drafts-v1:'))),false);
  const draftPage=recoveryPage;await draftPage.reload();await draftPage.getByRole('button',{name:'Add task',exact:true}).waitFor();assert.equal(await draftPage.getByRole('button',{name:'Review draft'}).count(),0);
  console.log('Offline progress recovers independently. Closing a task does not save a draft.');





  let releaseQuota;const quotaGate=new Promise(resolve=>releaseQuota=resolve);await draftPage.route(`**/api/workspace/tasks/${a.id}`,async route=>{if(route.request().method()==='PATCH')await quotaGate;await route.continue();});await draftPage.evaluate(()=>{window.originalStorageSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.startsWith('coliconstruct-progress-v1:'))throw new DOMException('Test quota exceeded','QuotaExceededError');return window.originalStorageSetItem.call(this,key,value);};});
  await draftPage.getByRole('checkbox',{name:'Reopen task Fast A',exact:true}).uncheck();await draftPage.getByText('Device recovery unavailable. Keep this page open until changes save.',{exact:true}).waitFor({state:'attached'});assert.equal(await draftPage.getByRole('checkbox',{name:'Complete task Fast A',exact:true}).getAttribute('aria-busy'),'true');await draftPage.evaluate(()=>Storage.prototype.setItem=window.originalStorageSetItem);releaseQuota();await draftPage.waitForFunction(()=>!document.querySelector('[aria-label="Tasks table"] input[aria-busy="true"]'));assert.equal(await draftPage.getByText('Device recovery unavailable. Keep this page open until changes save.',{exact:true}).count(),0);
  console.log('Device storage errors remain visible for offline progress.');

  await draftPage.goto(`${origin}/tasks?view=table&month=2026-11`);await draftPage.getByRole('button',{name:'Add task',exact:true}).click();let regression=draftPage.getByRole('dialog',{name:'Create a task',exact:true});await regression.locator('[name="title"]').fill('Checklist form regression');await pickTaskDates(regression, '2026-11-02');await regression.getByRole('button',{name:'Assignee',exact:true}).click();await draftPage.getByRole('dialog',{name:'Choose an assignee',exact:true}).getByRole('button',{name:'Seed Member',exact:true}).click();await regression.getByRole('button',{name:'Add subtask',exact:true}).click();await regression.getByLabel('Subtask 1',{exact:true}).fill('Inspect equipment');await regression.getByRole('button',{name:'Add subtask',exact:true}).click();await regression.getByLabel('Subtask 2',{exact:true}).fill('Submit report');await regression.getByRole('button',{name:'Create task',exact:true}).click();try{await regression.waitFor({state:'hidden'});}catch(cause){console.log('Checklist draft diagnostic',await regression.evaluate(el=>({active:document.activeElement?.outerHTML,alerts:[...el.querySelectorAll('[role="alert"]')].map(n=>n.textContent),fields:[...el.querySelector('form').elements].filter(n=>n.name).map(n=>({name:n.name,value:n.value,valid:n.validity?.valid,message:n.validationMessage}))})));throw cause;}



  await draftPage.goto(`${origin}/tasks?view=table&month=${today.slice(0,7)}`);await draftPage.getByRole('checkbox',{name:'Complete task Fast A',exact:true}).waitFor();await adminContext.setOffline(true);await draftPage.getByRole('checkbox',{name:'Complete task Fast A',exact:true}).check();await draftPage.close();await adminContext.setOffline(false);const archivedPage=await adminContext.newPage();archivedPage.on('pageerror',error=>errors.push(error.message));const archivedVersion=(await pool.query('SELECT version FROM tm_task WHERE id=$1',[a.id])).rows[0].version;assert.equal((await archivedPage.request.patch(`${origin}/api/workspace/tasks/${a.id}`,{headers:{Origin:origin},data:{version:archivedVersion,archived:true}})).status(),200);await archivedPage.goto(`${origin}/tasks?view=table`);const archivedFailure=archivedPage.getByRole('alert').filter({hasText:/This task is no longer active|Task not found/});await archivedFailure.waitFor();assert.equal((await pool.query('SELECT status FROM tm_task WHERE id=$1',[a.id])).rows[0].status,'To do');assert.equal(await archivedPage.getByRole('checkbox',{name:'Complete task Fast A',exact:true}).count(),0);await archivedFailure.getByRole('button',{name:'Discard',exact:true}).click();assert.equal(await archivedPage.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('coliconstruct-progress-v1:')).length),0);
  console.log('Recovery does not restore an inactive task to the visible list or replay its pending checkbox write.');
  assert.deepEqual(errors,[]);console.log("Confirmed states survive reload and assigned members can save independent task/checklist progress without acquiring administrative editing rights. Ephemeral database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
