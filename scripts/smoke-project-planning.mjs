import { officialHolidays } from "../lib/ph-holidays.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync } from "node:fs";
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
  await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Project",exact:true}).click();let dialog=adminPage.getByRole("dialog",{name:"Create a project",exact:true});await dialog.getByLabel("Project name",{exact:true}).fill("Construction Alpha");await dialog.getByLabel("Client",{exact:true}).fill("Coliconstruct client");assert.equal(await dialog.getByLabel("Site address",{exact:true}).evaluate(el=>el.tagName),"TEXTAREA");await dialog.getByLabel("Site address",{exact:true}).fill("Manila construction site\nBuilding A, second floor");await dialog.getByLabel("Project start",{exact:true}).fill("2000-01-01");await dialog.getByLabel("Target finish",{exact:true}).fill("2030-12-31");assert.equal(await dialog.getByLabel("Project status",{exact:true}).count(),0);assert.equal(await dialog.getByRole("checkbox",{name:/Construction planning/}).count(),0);await dialog.getByRole("button",{name:"Project manager",exact:true}).click();await adminPage.getByRole("dialog",{name:"Choose project manager",exact:true}).getByRole("button",{name:"Seed Member",exact:true}).click();await dialog.getByRole("button",{name:"Save project",exact:true}).click();await dialog.waitFor({state:"hidden"});const project=(await pool.query("SELECT * FROM tm_project WHERE name='Construction Alpha'")).rows[0];assert.equal(project.manager_id,member.id);assert.equal(project.construction,true);assert.equal(project.status,"Planning");assert.equal(project.site_address,"Manila construction site\nBuilding A, second floor");await adminPage.getByRole("button",{name:"Edit Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Edit project details",exact:true});await dialog.getByLabel("Project status",{exact:true}).selectOption("In progress");await dialog.getByRole("button",{name:"Save project",exact:true}).click();await dialog.waitFor({state:"hidden"});
  await adminPage.getByRole("button",{name:"Construction Alpha",exact:true}).click();let panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("heading",{name:"No tasks yet",exact:true}).waitFor();await panel.getByRole("button",{name:"Add task to Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});await dialog.getByRole("textbox",{name:"Task name",exact:true}).fill("Excavate site");await dialog.getByLabel("Phase",{exact:true}).fill("Site works");await dialog.getByLabel("WBS",{exact:true}).fill("1.2");await dialog.getByLabel("Start date",{exact:true}).fill("2000-01-01");await dialog.getByLabel("End date",{exact:true}).fill("2000-01-02");await dialog.getByRole("button",{name:"Create task",exact:true}).click();await dialog.waitFor({state:"hidden"});await panel.getByRole("button",{name:"Edit Excavate site",exact:true}).waitFor();
  const create=async(data)=>{const response=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{projectId:project.id,...data}});assert.equal(response.status(),201);return response.json();};await create({title:"Site inspection",phase:"Site works",wbs:"1.10",status:"Done",allDayDate:today,endDate:today,subtasks:[{id:"inspect",title:"Inspect foundations",done:true}]});await create({title:"Pour foundation",phase:"Foundation",wbs:"2",allDayDate:today,endDate:today,subtasks:[{id:"pour",title:"Concrete check",done:false}]});await adminPage.reload();await adminPage.getByRole("button",{name:"Collapse tasks for Construction Alpha",exact:true}).waitFor();panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("button",{name:"Edit Site inspection",exact:true}).waitFor();assert.equal(await panel.getByLabel("Project progress",{exact:true}).count(),0);assert.equal(await panel.getByRole("cell",{name:"Site works",exact:true}).count(),1);assert.equal(await panel.getByRole("cell",{name:"Foundation",exact:true}).count(),1);
  const table=panel.getByRole("region",{name:"Tasks table for Construction Alpha",exact:true});assert.equal(await panel.getByRole("combobox",{name:"Sort tasks for Construction Alpha",exact:true}).count(),0);const checkRow=table.getByRole("row").filter({hasText:"Site inspection"});assert.equal(await checkRow.locator("summary").count(),0);await checkRow.getByText("1.10.1",{exact:true}).waitFor();await checkRow.locator('[aria-label="Duration: 1 day"]:visible').waitFor();await checkRow.locator("td").nth(6).locator('[aria-label="Aging: 0 days"]').waitFor();assert.equal(await table.getByRole("columnheader",{name:"Aging",exact:true}).count(),1);const box=await checkRow.locator('[data-slot="task-checklist-progress"]').boundingBox(),number=await checkRow.getByText("1.10",{exact:true}).boundingBox();assert.ok(Math.abs((box.y+box.height/2)-(number.y+number.height/2))<4);const titles=await table.locator("tbody tr button[title^='Edit ']").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("title")));assert.ok(titles.indexOf("Edit Excavate site")<titles.indexOf("Edit Site inspection"));
  await panel.getByRole("combobox",{name:"Filter phase for Construction Alpha",exact:true}).click();await adminPage.getByRole("option",{name:"Site works",exact:true}).click();assert.equal(await table.getByRole("button",{name:"Edit Pour foundation",exact:true}).count(),0);await panel.getByRole("textbox",{name:"Search tasks in Construction Alpha",exact:true}).fill("Excavate");
  const download=adminPage.waitForEvent("download");await panel.getByRole("button",{name:"Download PDF for Construction Alpha",exact:true}).click();const pdf=await download;assert.ok(pdf.suggestedFilename().endsWith("-report.pdf"));await pdf.saveAs(".artifacts/construction-project.pdf");const report=readFileSync(".artifacts/construction-project.pdf","latin1");assert.ok(report.includes("/Title (Project report - Construction Alpha)"));assert.ok(report.includes("/Subject (Project summary, task schedule and Gantt chart)"));assert.ok([...report.matchAll(/\/Type \/Page\b/g)].length>=3,"Report includes summary, schedule and Gantt pages");await panel.getByRole("button",{name:"Clear filters",exact:true}).click();await table.getByRole("button",{name:"Edit Pour foundation",exact:true}).waitFor();
  await panel.getByRole("button",{name:"Gantt",exact:true}).click();await panel.getByRole("region",{name:"Project Gantt timeline",exact:true}).waitFor();await panel.getByRole("button",{name:/^Open Excavate site:/}).click();dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});assert.equal(await dialog.getByLabel("WBS",{exact:true}).inputValue(),"1.2");assert.equal(await dialog.getByLabel("Phase",{exact:true}).inputValue(),"Site works");await dialog.getByRole("button",{name:"Duplicate task",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.equal(await dialog.getByLabel("WBS",{exact:true}).inputValue(),"");assert.equal(await dialog.getByLabel("Phase",{exact:true}).inputValue(),"Site works");await dialog.getByRole("button",{name:"Close task editor",exact:true}).click();
  console.log("Project details, manager selection, construction task creation, numeric WBS grouping, phase/search filters, independent progress and full-project PDF export passed through real APIs.");
  for(const theme of ["light","dark"])for(const width of [1280,390,320]) {await adminPage.setViewportSize({width,height:844});await adminPage.evaluate(theme=>{localStorage.setItem("coliconstruct-theme",theme);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:theme}));},theme);await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Construction Alpha",exact:true}).click();panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("button",{name:"Edit Excavate site",exact:true}).waitFor();assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const alignedRow=panel.getByRole("row").filter({hasText:"Site inspection"}),alignedBox=await alignedRow.locator('[data-slot="task-checklist-progress"]').boundingBox(),alignedNumber=await alignedRow.getByText("1.10",{exact:true}).boundingBox();await adminPage.screenshot({path:`.artifacts/project-row-align-${theme}-${width}.png`,animations:"disabled"});assert.ok(Math.abs((alignedBox.y+alignedBox.height/2)-(alignedNumber.y+alignedNumber.height/2))<4,JSON.stringify({width,theme,alignedBox,alignedNumber}));assert.equal(await alignedRow.getByRole("checkbox",{name:"Complete Inspect foundations",exact:true}).count(),1);await adminPage.screenshot({path:`.artifacts/construction-${theme}-${width}.png`,animations:"disabled"});await adminPage.getByRole("button",{name:"Edit Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Edit project details",exact:true});assert.equal(await dialog.getByLabel("Client",{exact:true}).inputValue(),"Coliconstruct client");assert.equal(await dialog.getByLabel("Project status",{exact:true}).inputValue(),"In progress");const footer=await dialog.getByRole("button",{name:"Save project",exact:true}).boundingBox();assert.ok(footer.y>=0&&footer.y+footer.height<=844);await adminPage.screenshot({path:`.artifacts/construction-modal-${theme}-${width}.png`,animations:"disabled"});await dialog.getByRole("button",{name:"Close project editor",exact:true}).click();}

  const legacyResponse=await adminPage.request.post(`${origin}/api/workspace/projects`,{headers:{Origin:origin},data:{name:'Legacy project',construction:false}});assert.equal(legacyResponse.status(),201);const legacy=await legacyResponse.json();await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole('button',{name:'Legacy project',exact:true}).click();const legacyPanel=adminPage.getByRole('region',{name:'Tasks for Legacy project',exact:true});await legacyPanel.getByRole('heading',{name:'No tasks yet',exact:true}).waitFor();await legacyPanel.getByRole('button',{name:'Add task to Legacy project',exact:true}).click();dialog=adminPage.getByRole('dialog',{name:'Create a task',exact:true});await dialog.getByRole('textbox',{name:'Task name',exact:true}).fill('Legacy project work');await dialog.getByLabel('Phase',{exact:true}).fill('Preparation');await dialog.getByLabel('WBS',{exact:true}).fill('1');await dialog.getByRole('button',{name:'Create task',exact:true}).click();await dialog.waitFor({state:'hidden'});await legacyPanel.getByRole('combobox',{name:'Filter phase for Legacy project',exact:true}).waitFor();assert.equal((await pool.query('SELECT construction FROM tm_project WHERE id=$1',[legacy.id])).rows[0].construction,false);await adminPage.getByRole('button',{name:'Edit Legacy project',exact:true}).click();dialog=adminPage.getByRole('dialog',{name:'Edit project details',exact:true});assert.equal(await dialog.getByRole('checkbox',{name:/Construction planning/}).count(),0);assert.equal(await dialog.getByLabel('Site address',{exact:true}).evaluate(el=>el.tagName),'TEXTAREA');await dialog.getByLabel('Client',{exact:true}).fill('Legacy client update');await dialog.getByRole('button',{name:'Save project',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal((await pool.query('SELECT construction FROM tm_project WHERE id=$1',[legacy.id])).rows[0].construction,false);
  console.log('Every project has phase/WBS tools, including legacy projects with construction disabled. Create defaults to Planning, edit retains manual status, and site-address line breaks persist.');
  assert.deepEqual(errors,[]);console.log("Project forms, phase groups and progress fit desktop/390/320 in both themes. Existing records and manual project status survive reload. Ephemeral database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
