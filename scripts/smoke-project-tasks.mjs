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
  const create=async(resource,data)=>{const result=await adminPage.request.post(`${origin}/api/workspace/${resource}`,{headers:{Origin:origin},data});assert.equal(result.status(),201);return result.json();};
  const project=await create("projects",{name:"Inline A",description:"Project work"}),other=await create("projects",{name:"Inline B"});await create("projects",{name:"Empty project"});
  const old=await create("tasks",{title:"Old project work",projectId:project.id,status:"Done",allDayDate:"2000-01-01",endDate:"2000-01-01"});
  const current=await create("tasks",{title:"Current project work",projectId:project.id,assigneeId:member.id,allDayDate:today,endDate:today,subtasks:[{id:"inline-step",title:"Inspect inline work",done:false}]});
  await create("tasks",{title:"Other project work",projectId:other.id,allDayDate:today,endDate:today});
  await create("tasks",{title:"Unscheduled project work",projectId:other.id});
  await create("tasks",{title:"Archived project work",projectId:project.id,archived:true});
  await pool.query(`INSERT INTO tm_task(id,workspace_id,project_id,title,status,priority,all_day_date,due_date,completed_at,created_by) SELECT md5('inline-task-' || n)::uuid,'smoke-company',$1,'Old project row ' || n,'Done','Low','2000-01-01','2000-01-01',now(),$2 FROM generate_series(1,100) n`,[project.id,admin.id]);
  const reads=[];adminPage.on("request",request=>{const url=new URL(request.url());if(url.pathname==="/api/workspace/tasks"&&url.searchParams.has("project"))reads.push(url.searchParams.get("project"));});
  await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Inline A",exact:true}).waitFor();assert.equal(reads.length,0);
  await adminPage.getByRole("button",{name:"Expand tasks for Inline A",exact:true}).click();let panel=adminPage.getByRole("region",{name:"Tasks for Inline A",exact:true}),table=adminPage.getByRole("region",{name:"Tasks table for Inline A",exact:true});await table.getByRole("button",{name:"Edit Current project work",exact:true}).waitFor();assert.equal(await table.locator("tbody tr").count(),102);assert.equal(reads.length,2);assert.ok(reads.every(id=>id===project.id));assert.equal(await table.getByText("Archived project work",{exact:true}).count(),0);assert.equal(new URL(adminPage.url()).pathname,"/admin/projects");
  assert.equal(await panel.getByRole("button",{name:"Month",exact:true}).count(),0);
  const views=panel.getByRole("group",{name:"Task view for Inline A",exact:true});await views.getByRole("button",{name:"Gantt",exact:true}).click();let gantt=panel.getByRole("region",{name:"Gantt for Inline A",exact:true});await gantt.getByRole("region",{name:"Project Gantt timeline",exact:true}).waitFor();assert.equal(await gantt.locator("tbody tr").count(),102);assert.equal(reads.length,2);await gantt.getByRole("button",{name:/^Open Current project work:/}).click();let ganttDialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});await ganttDialog.getByRole("button",{name:"Close task editor",exact:true}).click();await gantt.getByRole("group",{name:"Gantt zoom",exact:true}).getByRole("button",{name:"Months",exact:true}).click();await views.getByRole("button",{name:"Table",exact:true}).click();assert.equal(await table.locator("tbody tr").count(),102);

  const search=panel.getByRole("textbox",{name:"Search tasks in Inline A",exact:true});
  const statusFilter=panel.getByRole("combobox",{name:"Filter task status for Inline A",exact:true});
  assert.equal(await panel.getByRole("combobox",{name:"Sort tasks for Inline A",exact:true}).count(),0);
  assert.equal(await table.getByRole("button",{name:"Sort by priority",exact:true}).count(),0);
  async function choose(picker,name) {await picker.click();await adminPage.getByRole("option",{name,exact:true}).click();}
  await search.fill("CURRENT project");assert.equal(await table.locator("tbody tr").count(),1);assert.equal(await table.getByText("Inline A",{exact:true}).count(),0);
  await choose(statusFilter,"Done");await table.getByRole("heading",{name:"No matching tasks",exact:true}).waitFor();await panel.getByRole("button",{name:"Clear filters",exact:true}).click();assert.equal(await search.inputValue(),"");assert.equal(await table.locator("tbody tr").count(),102);
  await choose(statusFilter,"Done");assert.equal(await table.locator("tbody tr").count(),101);
  await choose(statusFilter,"In progress");await table.getByRole("heading",{name:"No matching tasks",exact:true}).waitFor();await choose(statusFilter,"On Hold");await table.getByRole("heading",{name:"No matching tasks",exact:true}).waitFor();await choose(statusFilter,"To do");assert.equal(await table.locator("tbody tr").count(),1);await choose(statusFilter,"All statuses");
  assert.equal(reads.length,2);
  console.log("Project task search, every status, empty-result recovery and fixed WBS ordering work without extra API reads or duplicate project badges.");
  console.log("Project expansion lazily loads paginated full history, excludes other/archived tasks and Gantt shows full project history without navigation or extra reads.");
  const row=table.getByRole("row").filter({hasText:"Current project work"});assert.equal(await row.locator("summary").count(),0);const prefix=await row.locator("td").nth(1).locator("button").first().locator("span").first().innerText();assert.equal(await row.getByText(`${prefix}.1`,{exact:true}).count(),1);let saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname===`/api/workspace/tasks/${current.id}`);await row.getByRole("checkbox",{name:"Complete Inspect inline work",exact:true}).click();assert.equal((await saved).status(),200);
  saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname===`/api/workspace/tasks/${current.id}`);await row.getByRole("checkbox",{name:"Complete task Current project work",exact:true}).click();assert.equal((await saved).status(),200);assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1",[current.id])).rows[0].status,"Done");
  await row.getByRole("combobox",{name:"Priority for Current project work",exact:true}).click();saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname===`/api/workspace/tasks/${current.id}`);await adminPage.getByRole("option",{name:"High",exact:true}).click();assert.equal((await saved).status(),200);
  await row.getByRole("button",{name:"Edit end date for Current project work",exact:true}).click();const dates=adminPage.getByRole("dialog",{name:"Edit end date",exact:true});assert.equal(await adminPage.getByRole("dialog",{name:"Task details",exact:true}).count(),0);await dates.getByLabel("End date",{exact:true}).fill(today);await dates.getByRole("button",{name:"Save",exact:true}).click();await dates.waitFor({state:"hidden"});
  await row.getByRole("button",{name:"Edit Current project work",exact:true}).scrollIntoViewIfNeeded();const scroll=await adminPage.evaluate(()=>scrollY);await row.getByRole("button",{name:"Edit Current project work",exact:true}).click();let dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});await dialog.getByLabel("Task name",{exact:true}).fill("Current project updated");await dialog.getByRole("button",{name:"Save",exact:true}).click();await dialog.waitFor({state:"hidden"});await table.getByText("Current project updated",{exact:true}).waitFor();assert.ok(Math.abs((await adminPage.evaluate(()=>scrollY))-scroll)<2);assert.equal(new URL(adminPage.url()).pathname,"/admin/projects");
  await panel.getByRole("button",{name:"Add task to Inline A",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.equal(await dialog.locator('select[name="project"]').inputValue(),project.id);await dialog.getByLabel("Task name",{exact:true}).fill("Created inside project");await dialog.getByRole("button",{name:"Create task",exact:true}).click();await dialog.waitFor({state:"hidden"});await table.getByText("Created inside project",{exact:true}).waitFor();const created=(await pool.query("SELECT id,project_id FROM tm_task WHERE title='Created inside project'")).rows[0];assert.equal(created.project_id,project.id);assert.equal(await table.locator("tbody tr").count(),103);assert.equal(reads.length,2);
  console.log("Shared checklist/status/priority/date controls, details saves and project-prefilled creation stay on Projects and update the original task records.");
  await table.getByRole("button",{name:"Edit Old project work",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});const focusedRefresh=adminPage.waitForResponse(response=>new URL(response.url()).pathname==="/api/workspace/snapshot");await adminPage.evaluate(()=>window.dispatchEvent(new Event("focus")));await focusedRefresh;assert.equal(await adminPage.getByText("Loading project tasks…",{exact:true}).count(),0);assert.equal(reads.length,2);await adminPage.waitForFunction(()=>Array.from(document.querySelectorAll('section[aria-labelledby]')).some(section=>section.querySelector("h3")?.textContent==="Tasks for Inline A"&&section.getAttribute("aria-busy")==="false"),null,{timeout:45000}).catch(async error=>{console.log(JSON.stringify(await adminPage.locator("section[aria-labelledby]").evaluateAll(nodes=>nodes.map(node=>({heading:node.querySelector("h3")?.textContent,busy:node.getAttribute("aria-busy"),text:node.textContent.slice(0,250)})))));console.log({reads});throw error;});await dialog.getByLabel("Task name",{exact:true}).fill("Old project work updated");saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname===`/api/workspace/tasks/${old.id}`);await dialog.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await saved).status(),200);await dialog.waitFor({state:"hidden"});assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_task WHERE id=$1",[old.id])).rows[0].n,1);
  const delayProject=async route=>{await new Promise(resolve=>setTimeout(resolve,400));await route.continue();};await adminPage.route(`**/api/workspace/tasks?project=${project.id}*`,delayProject);const request=adminPage.waitForRequest(req=>new URL(req.url()).pathname==="/api/workspace/tasks"&&new URL(req.url()).searchParams.get("project")===project.id);await adminPage.getByRole("button",{name:"Refresh data",exact:true}).click();await request;assert.equal(await table.getByText("Old project work updated",{exact:true}).isVisible(),true);assert.equal(await adminPage.getByText("Loading project tasks…",{exact:true}).count(),0);await adminPage.waitForFunction(()=>Array.from(document.querySelectorAll('section[aria-labelledby]')).some(section=>section.querySelector("h3")?.textContent==="Tasks for Inline A"&&section.getAttribute("aria-busy")==="false"));await adminPage.unroute(`**/api/workspace/tasks?project=${project.id}*`,delayProject);
  console.log("Recent focus refresh reuses project history; explicit refresh keeps rows visible while revalidating in the background.");
  await adminPage.getByRole("button",{name:"Empty project",exact:true}).click();await adminPage.getByRole("region",{name:"Tasks for Empty project",exact:true}).getByRole("heading",{name:"No tasks yet",exact:true}).waitFor();assert.equal(await adminPage.getByRole("region",{name:"Tasks for Inline A",exact:true}).count(),0);
  const fail=route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Project unavailable test"})});await adminPage.route(`**/api/workspace/tasks?project=${other.id}*`,fail);await adminPage.getByRole("button",{name:"Inline B",exact:true}).click();const otherPanel=adminPage.getByRole("region",{name:"Tasks for Inline B",exact:true});await otherPanel.getByRole("button",{name:"Retry",exact:true}).waitFor();await adminPage.unroute(`**/api/workspace/tasks?project=${other.id}*`,fail);await otherPanel.getByRole("button",{name:"Retry",exact:true}).click();await otherPanel.getByText("Other project work",{exact:true}).waitFor();const cachedReads=reads.length;await adminPage.getByRole("button",{name:"Inline B",exact:true}).click();await adminPage.getByRole("button",{name:"Inline B",exact:true}).click();await otherPanel.getByText("Other project work",{exact:true}).waitFor();assert.equal(reads.length,cachedReads);
  console.log("Historical edits survive focus refresh, one project expands at a time, and failed loads retry locally with cached reopening.");
  for(const theme of ["light","dark"])for(const width of [1280,390,320]){
    await adminPage.setViewportSize({width,height:844});await adminPage.evaluate(theme=>{localStorage.setItem("coliconstruct-theme",theme);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:theme}));},theme);await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Inline B",exact:true}).click();await adminPage.getByRole("region",{name:"Tasks table for Inline B",exact:true}).waitFor();assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.equal(new URL(adminPage.url()).pathname,"/admin/projects");const projectWidth=await adminPage.getByRole("button",{name:"Inline B",exact:true}).locator("xpath=ancestor::td").boundingBox();assert.ok(projectWidth.width>80);if(width<768){const mobileTable=adminPage.getByRole("region",{name:"Tasks table for Inline B",exact:true});assert.equal(await mobileTable.getByRole("combobox",{name:"Status for Other project work",exact:true}).isVisible(),true);const startButton=mobileTable.getByRole("button",{name:"Edit start date for Other project work",exact:true});assert.equal(await startButton.isVisible(),true);const range=await startButton.boundingBox();assert.ok(range.x>=0&&range.x+range.width<=width);await startButton.click();await adminPage.getByRole("dialog",{name:"Edit start date",exact:true}).waitFor();await adminPage.keyboard.press("Escape");}await adminPage.screenshot({path:`.artifacts/project-inline-${theme}-${width}.png`,animations:"disabled"});const mobilePanel=adminPage.getByRole("region",{name:"Tasks for Inline B",exact:true});await mobilePanel.getByRole("button",{name:"Gantt",exact:true}).click();await mobilePanel.getByRole("region",{name:"Project Gantt timeline",exact:true}).waitFor();await mobilePanel.getByText("Unscheduled",{exact:true}).waitFor();assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await adminPage.screenshot({path:`.artifacts/project-gantt-${theme}-${width}.png`,animations:"disabled"});await adminPage.getByRole("button",{name:"Add task to Inline B",exact:true}).first().click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.equal(await dialog.locator('select[name="project"]').inputValue(),other.id);await dialog.getByRole("button",{name:"Close task editor",exact:true}).click();
  }
  await adminPage.setViewportSize({width:1280,height:844});await adminPage.goto(`${origin}/tasks`);await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Created inside project",exact:true}).waitFor();
  assert.equal(await adminPage.getByRole("button",{name:"Unassigned",exact:true}).count(),0);
  await adminPage.getByRole("button",{name:"Filter calendar by project",exact:true}).click();let picker=adminPage.getByRole("dialog",{name:"Filter by project",exact:true});await picker.getByRole("textbox",{name:"Search projects",exact:true}).fill("Inline B");await picker.getByRole("button",{name:"Inline B",exact:true}).click();assert.equal(new URL(adminPage.url()).searchParams.get("project"),other.id);await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Other project work",exact:true}).waitFor();assert.equal(await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Created inside project",exact:true}).count(),0);await adminPage.reload();await adminPage.getByRole("button",{name:"Filter calendar by project",exact:true}).click();picker=adminPage.getByRole("dialog",{name:"Filter by project",exact:true});await picker.getByRole("button",{name:"All projects",exact:true}).click();await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Created inside project",exact:true}).waitFor();assert.equal(new URL(adminPage.url()).searchParams.get("project"),null);
  console.log("Calendar project picker filters actual events, persists selection across reload, resets to All projects and replaces Unassigned on mobile.");
  await login(memberPage,member.email);assert.equal((await memberPage.request.get(`${origin}/api/workspace/tasks?project=${project.id}`)).status(),403);await memberPage.goto(`${origin}/admin/projects`);await memberPage.waitForURL(url=>url.pathname==="/tasks");assert.equal(await memberPage.getByRole("region",{name:"Projects table",exact:true}).count(),0);
  assert.deepEqual(errors,[]);console.log("Inline project tables and task modals fit desktop/390/320 in both themes; main Calendar shares the same records and member permissions remain intact. Ephemeral database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
