import { officialHolidays } from "../lib/ph-holidays.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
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
let child, browser, pool, debugPage;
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
  const adminPage = await adminContext.newPage(); const memberPage = await memberContext.newPage();debugPage=adminPage;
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

  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()),month=today.slice(0,7);
  const shift=days=>{const value=new Date(today+"T12:00:00Z");value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
  const createdProject=await adminPage.request.post(`${origin}/api/workspace/projects`,{headers:{Origin:origin},data:{name:"Flow project",description:"Project shortcut"}});assert.equal(createdProject.status(),201);const project=await createdProject.json();
  const sourceResponse=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Reusable work",descriptionDoc:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Reusable note"}]}]},projectId:project.id,assigneeId:member.id,color:"#19a7ce",priority:"High",status:"Done",allDayDate:shift(-3),endDate:today,subtasks:[{id:"original-check",title:"Inspect work",done:true}]}});assert.equal(sourceResponse.status(),201);const source=await sourceResponse.json();
  await pool.query(`INSERT INTO tm_task(id,workspace_id,title,description,status,priority,all_day_date,due_date,completed_at,created_by) SELECT md5('old-task-' || n)::uuid,'smoke-company','Historical ' || n,repeat('Historical note ',200),'Done','Low','2000-01-01','2000-01-01',now(),$1 FROM generate_series(1,400) n`,[admin.id]);
  const current=await adminPage.request.get(`${origin}/api/workspace/snapshot?month=${month}`),payload=await current.json();assert.equal(current.status(),200);assert.equal(payload.tasks.length,1);assert.equal(payload.summary.total,1);assert.equal(payload.summary.projects[project.id].total,1);assert.ok(JSON.stringify(payload).length<15000);
  const historical=await adminPage.request.get(`${origin}/api/workspace/snapshot?month=2000-01`);assert.equal((await historical.json()).tasks.length,400);
  console.log("400 historical completed records stay outside the initial month payload; older periods are available on demand.");
  await adminPage.goto(`${origin}/admin/projects`);const projects=adminPage.getByRole("region",{name:"Projects table",exact:true});assert.equal(await adminPage.getByRole("button",{name:/Archive|Restore/}).count(),0);assert.equal(await adminPage.getByText("Include archived",{exact:true}).count(),0);assert.ok((await projects.locator("thead").getAttribute("class")).includes("bg-shell-header"));
  await projects.getByRole("button",{name:"View tasks for Flow project",exact:true}).click();await adminPage.getByRole("region",{name:"Tasks table for Flow project",exact:true}).getByRole("button",{name:"Edit Reusable work",exact:true}).waitFor();assert.equal(new URL(adminPage.url()).pathname,"/admin/projects");
  await adminPage.goto(`${origin}/tasks?view=table&project=${project.id}&month=${month}`);const table=adminPage.getByRole("region",{name:"Tasks table",exact:true});await table.getByRole("button",{name:"Edit Reusable work",exact:true}).waitFor();assert.equal(await table.locator("tbody tr").count(),1);
  const taskViews = adminPage.getByRole("group", {name:"Task view", exact:true});
  for (const name of ["Table", "Board", "Table"]) {
    await taskViews.getByRole("button",{name,exact:true}).click();
    assert.equal(new URL(adminPage.url()).searchParams.get("project"), project.id);
    if (name === "Board") {
      await adminPage.locator(".task-card").getByText("Reusable work",{exact:true}).waitFor();
      assert.equal(await adminPage.locator(".task-card").count(), 1);
    } else {
      await table.getByRole("button",{name:"Edit Reusable work",exact:true}).waitFor();
      assert.equal(await table.locator("tbody tr").count(), 1);
    }
  }
  await adminPage.reload();await table.getByRole("button",{name:"Edit Reusable work",exact:true}).waitFor();await adminPage.getByRole("button",{name:/^Filters/}).click();assert.equal(await adminPage.getByRole("combobox",{name:"Filter by project",exact:true}).inputValue(),project.id);assert.equal(await adminPage.getByRole("button",{name:"Archived tasks",exact:true}).count(),0);
  await adminPage.getByRole("button",{name:"New task",exact:true}).click();let editor=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.match(await editor.getByRole("button",{name:"Project",exact:true}).innerText(),/Flow project/);await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
  await table.getByRole("button",{name:"Edit Reusable work",exact:true}).click();await adminPage.getByRole("dialog",{name:"Task details",exact:true}).getByRole("button",{name:"Duplicate task",exact:true}).click();editor=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.equal(await editor.getByLabel("Task name",{exact:true}).inputValue(),"Reusable work (copy)");assert.equal(await editor.getByLabel("Start date",{exact:true}).inputValue(),today);assert.equal(await editor.getByLabel("End date",{exact:true}).inputValue(),today);assert.equal(await editor.locator('input[name="status"]').count(),0);assert.equal(await editor.getByRole("checkbox",{name:"Complete subtask 1: Inspect work",exact:true}).isChecked(),false);assert.equal(await editor.getByLabel("Subtask 1",{exact:true}).getAttribute("data-subtask-id")==="original-check",false);
  assert.match(await editor.getByRole("textbox",{name:"Description",exact:true}).innerText(),/Reusable note/);await editor.getByRole("button",{name:"Create task",exact:true}).click();await editor.waitFor({state:"hidden"});
  let copy=(await pool.query("SELECT * FROM tm_task WHERE title='Reusable work (copy)'")).rows[0];assert.equal(copy.status,"To do");assert.equal(copy.priority,"High");assert.equal(copy.project_id,project.id);assert.equal(copy.color,"#19a7ce");assert.equal(copy.subtasks[0].done,false);assert.notEqual(copy.subtasks[0].id,"original-check");const original=(await pool.query("SELECT * FROM tm_task WHERE id=$1",[source.id])).rows[0];assert.equal(original.status,"Done");assert.equal(original.subtasks[0].done,true);
  console.log("Project shortcut survives refresh, preselects new tasks and duplicate preserves rich notes/color/project while resetting completion and dates.");
  const standaloneResponse=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Standalone preservation",assigneeId:admin.id,allDayDate:today,endDate:today}});assert.equal(standaloneResponse.status(),201);const standalone=await standaloneResponse.json();await adminPage.goto(`${origin}/tasks?view=table&project=${project.id}&month=${month}&task=${standalone.id}`);const standaloneEditor=adminPage.getByRole("dialog",{name:"Task details",exact:true});await standaloneEditor.getByLabel("Task name",{exact:true}).waitFor();assert.equal(await standaloneEditor.locator('select[name="project"]').inputValue(),"");await standaloneEditor.getByLabel("Task name",{exact:true}).fill("Standalone kept");await standaloneEditor.getByRole("button",{name:"Save",exact:true}).click();await standaloneEditor.waitFor({state:"hidden"});assert.equal((await pool.query("SELECT project_id FROM tm_task WHERE id=$1",[standalone.id])).rows[0].project_id,null);
  await adminPage.goto(`${origin}/admin/users`);await adminPage.getByRole("link",{name:"View tasks for Seed Member",exact:true}).click();await adminPage.waitForURL(url=>url.searchParams.get("user")===member.id);await table.getByRole("button",{name:"Edit Reusable work (copy)",exact:true}).waitFor();assert.equal(await table.locator("tbody tr").count(),2);
  await login(memberPage,member.email);await memberPage.goto(`${origin}/tasks`);await memberPage.getByRole("button",{name:"Notifications",exact:true}).click();let inbox=memberPage.getByRole("dialog",{name:"Notifications",exact:true});await inbox.getByRole("button").filter({hasText:"Reusable work (copy)"}).waitFor();await inbox.getByRole("button").filter({hasText:"Reusable work (copy)"}).click();await memberPage.waitForURL(url=>url.searchParams.get("task")===copy.id);let details=memberPage.getByRole("dialog",{name:"Task details",exact:true});await details.getByRole("button",{name:"View task details and schedule",exact:true}).click();await details.getByRole("textbox",{name:"Task name",exact:true}).waitFor();assert.equal(await details.getByRole("textbox",{name:"Task name",exact:true}).inputValue(),"Reusable work (copy)");assert.equal(await details.getByRole("button",{name:"Assignee",exact:true}).count(),0);await details.getByRole("button",{name:"Close task editor",exact:true}).click();
  await memberPage.getByRole("button",{name:"Notifications",exact:true}).click();inbox=memberPage.getByRole("dialog",{name:"Notifications",exact:true});await inbox.getByRole("checkbox",{name:"New task alerts",exact:true}).uncheck();await inbox.getByRole("button",{name:"Save",exact:true}).click();await inbox.getByText("Preferences saved.",{exact:true}).waitFor();await inbox.getByRole("button",{name:"Close notifications",exact:true}).click();
  copy=(await pool.query("SELECT * FROM tm_task WHERE id=$1",[copy.id])).rows[0];assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${copy.id}`,{headers:{Origin:origin},data:{version:copy.version,allDayDate:shift(1),endDate:shift(1)}})).status(),200);assert.equal((await memberPage.request.get(`${origin}/api/workspace/notifications`)).ok(),true);assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_notification WHERE task_id=$1",[copy.id])).rows[0].n,1);
  await memberPage.getByRole("button",{name:"Notifications",exact:true}).click();await inbox.getByRole("checkbox",{name:"New task alerts",exact:true}).check();await inbox.getByRole("checkbox",{name:"Due today or tomorrow",exact:true}).check();await inbox.getByRole("button",{name:"Save",exact:true}).click();await inbox.getByText("Preferences saved.",{exact:true}).waitFor();await inbox.getByRole("button",{name:"Close notifications",exact:true}).click();
  copy=(await pool.query("SELECT * FROM tm_task WHERE id=$1",[copy.id])).rows[0];assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${copy.id}`,{headers:{Origin:origin},data:{version:copy.version,allDayDate:today,endDate:today}})).status(),200);await memberPage.getByRole("button",{name:"Notifications",exact:true}).click();await inbox.getByText("Schedule changed",{exact:true}).waitFor();await inbox.getByText("Due soon",{exact:true}).waitFor();await inbox.getByRole("button",{name:"Mark all as read",exact:true}).click();await inbox.getByText("0 unread",{exact:true}).waitFor();await inbox.getByRole("button",{name:"Close notifications",exact:true}).click();
  await memberPage.goto(origin+"/settings");
  await memberPage.waitForURL("**/account");
  const due = memberPage.getByRole("checkbox",{name:"Due today or tomorrow",exact:true});
  assert.equal(await due.isChecked(), true);
  await due.uncheck();
  await memberPage.getByRole("button",{name:"Save notifications",exact:true}).click();
  await memberPage.getByText("Notification preferences saved.",{exact:true}).waitFor();
  await memberPage.reload();
  assert.equal(await due.isChecked(), false);
  await memberPage.goto(origin+"/tasks");
  await memberPage.getByRole("button",{name:"Notifications",exact:true}).click();
  await inbox.getByText("0 unread",{exact:true}).waitFor();
  assert.equal(await inbox.getByRole("checkbox",{name:"Due today or tomorrow",exact:true}).isChecked(),false);
  await inbox.getByRole("button",{name:"Close notifications",exact:true}).click();
  console.log("Member inbox opens the correct task, honors opt-out, supports due reminders and marks alerts read through real APIs.");
  for(const theme of ["light","dark"]) for(const width of [1280,390,320]) {
    await adminPage.setViewportSize({width,height:844});await adminPage.evaluate(theme=>{localStorage.setItem("coliconstruct-theme",theme);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:theme}));},theme);
    for(const path of ["/admin","/admin/projects","/admin/users"]) {await adminPage.goto(origin+path);assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(await adminPage.getByRole("button",{name:/Archive|Restore/}).count(),0);await adminPage.screenshot({path:`.artifacts/improvements-${path.replaceAll("/","-")}-${theme}-${width}.png`,animations:"disabled"});}
    await adminPage.getByRole("button",{name:"Notifications",exact:true}).click();const notifications=adminPage.getByRole("dialog",{name:"Notifications",exact:true});await notifications.getByRole("button",{name:"Refresh notifications",exact:true}).waitFor();assert.ok(await notifications.evaluate(node=>node.scrollWidth<=node.clientWidth));await adminPage.screenshot({path:`.artifacts/inbox-${theme}-${width}.png`,animations:"disabled"});await notifications.getByRole("button",{name:"Close notifications",exact:true}).click();
  }
  await adminPage.setViewportSize({width:1280,height:900});await adminPage.goto(`${origin}/admin`);await adminPage.getByLabel("Overview month",{exact:true}).fill("2000-01");await adminPage.waitForFunction(()=>document.querySelector('[aria-label="Task workspace"]')?.getAttribute("aria-busy")!=="true");await adminPage.getByRole("link",{name:"View tasks",exact:true}).click();await adminPage.waitForURL(url=>url.searchParams.get("month")==="2000-01");await table.getByText("Historical 1",{exact:true}).waitFor();assert.equal(await table.locator("tbody tr").count(),400);
  assert.deepEqual(errors,[]);console.log("Monthly overview navigation, branded tables, archive removal and inbox fit both themes at desktop/390/320. Ephemeral database only.");
} catch (cause) {
  if(debugPage) {console.log("Failure page",debugPage.url(),(await debugPage.locator("body").innerText()).slice(0,1800));await debugPage.screenshot({path:".artifacts/improvements-failure.png",fullPage:true});writeFileSync(".artifacts/improvements-failure.html",await debugPage.content());}
  throw cause;
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
