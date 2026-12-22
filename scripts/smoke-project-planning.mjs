import { pickTaskDates } from "./pick-task-dates.mjs";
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
  await adminPage.goto(`${origin}/admin/projects`);await adminPage.route("**/api/workspace/resources?*",async route=>{await new Promise(resolve=>setTimeout(resolve,500));await route.continue();},{times:1});
  await adminPage.locator("[data-project-create]").click();
  await adminPage.getByText("Loading clients…",{exact:true}).waitFor();
  let dialog=adminPage.getByRole("dialog",{name:"Create a project",exact:true});await dialog.getByLabel("Project name",{exact:true}).fill("Construction Alpha");await dialog.getByRole("button",{name:"Add client",exact:true}).click();const client=adminPage.getByRole("dialog",{name:"Add client",exact:true});await client.getByLabel("Name",{exact:true}).fill("Coliconstruct client");await client.getByLabel("Site address",{exact:true}).fill("Manila construction site, Building A, second floor");await client.getByLabel("Contact person",{exact:true}).fill("Lee");await client.getByRole("button",{name:"Save",exact:true}).click();await client.waitFor({state:"hidden"});assert.equal(await dialog.getByLabel("Site address",{exact:true}).count(),0);
  const clientSummary=dialog.getByRole("list",{name:"Client details"});
  assert.match(await clientSummary.innerText(),/Site address: Manila construction site/);
  assert.match(await clientSummary.innerText(),/Contact person: Lee/);
  const manager=dialog.getByRole("button",{name:"Project manager",exact:true});
  assert.ok(await manager.evaluate(el=>!!el.closest('[data-slot="dialog-footer-host"]')));
  const description=dialog.getByRole("textbox",{name:"Description",exact:true});
  await description.click();await adminPage.keyboard.press("Control+b");await adminPage.keyboard.type("Installation");await dialog.getByLabel("Project start",{exact:true}).fill("2000-01-01");await dialog.getByLabel("Target finish",{exact:true}).fill("2030-12-31");assert.equal(await dialog.getByLabel("Project status",{exact:true}).count(),0);assert.equal(await dialog.getByRole("checkbox",{name:/Construction planning/}).count(),0);await dialog.getByRole("button",{name:"Project manager",exact:true}).click();await adminPage.getByRole("dialog",{name:"Choose project manager",exact:true}).getByRole("button",{name:"Seed Member",exact:true}).click();await dialog.getByRole("button",{name:"Save project",exact:true}).click();await dialog.waitFor({state:"hidden"});const project=(await pool.query("SELECT * FROM tm_project WHERE name='Construction Alpha'")).rows[0];assert.equal(project.manager_id,member.id);assert.equal(project.construction,true);assert.equal(project.status,"Planning");assert.equal(project.site_address,"Manila construction site, Building A, second floor");await adminPage.getByRole("button",{name:"Edit Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Edit project details",exact:true});await dialog.getByLabel("Project status",{exact:true}).selectOption("In progress");await dialog.getByRole("button",{name:"Save project",exact:true}).click();await dialog.waitFor({state:"hidden"});
  await adminPage.getByRole("button",{name:"Construction Alpha",exact:true}).click();let panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("heading",{name:"No tasks yet",exact:true}).waitFor();await panel.getByRole("button",{name:"Add task to Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});await dialog.getByRole("textbox",{name:"Task name",exact:true}).fill("Excavate site");assert.equal(await dialog.getByLabel(/^(Phase|WBS)$/).count(),0);await pickTaskDates(dialog,"2000-01-01","2000-01-02");await dialog.getByRole("button",{name:"Create task",exact:true}).click();await dialog.waitFor({state:"hidden"});await panel.getByRole("button",{name:"Edit Excavate site",exact:true}).waitFor();
  const create=async(data)=>{const response=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{projectId:project.id,...data}});assert.equal(response.status(),201);return response.json();};await create({title:"Site inspection",status:"Done",allDayDate:today,endDate:today,subtasks:[{id:"inspect",title:"Inspect foundations",done:true}]});await create({title:"Pour foundation",allDayDate:today,endDate:today,subtasks:[{id:"pour",title:"Concrete check",done:false},{id:"cure",title:"Curing",done:true}]});await adminPage.reload();await adminPage.getByRole("button",{name:"Collapse tasks for Construction Alpha",exact:true}).waitFor();panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("button",{name:"Edit Site inspection",exact:true}).waitFor();assert.equal(await panel.getByLabel("Project progress",{exact:true}).count(),0);assert.equal(await panel.getByRole("cell",{name:"Site works",exact:true}).count(),0);assert.equal(await panel.getByRole("cell",{name:"Foundation",exact:true}).count(),0);
  const table=panel.getByRole("region",{name:"Tasks table for Construction Alpha",exact:true});assert.equal(await panel.getByRole("combobox",{name:"Sort tasks for Construction Alpha",exact:true}).count(),0);const checkRow=table.getByRole("row").filter({hasText:"Site inspection"});assert.equal(await checkRow.locator("summary").count(),0);await checkRow.getByText("2.1",{exact:true}).waitFor();await checkRow.locator('[aria-label="Duration: 1 day"]:visible').waitFor();await checkRow.locator("td").nth(6).locator('[aria-label="Aging: 0 days"]').waitFor();assert.equal(await table.getByRole("columnheader",{name:"Aging",exact:true}).count(),1);const box=await checkRow.locator('[data-slot="task-checklist-progress"]').boundingBox(),number=await checkRow.getByText("2",{exact:true}).boundingBox();assert.ok(Math.abs((box.y+box.height/2)-(number.y+number.height/2))<4);const titles=await table.locator("tbody tr button[title^='Edit ']").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("title")));assert.ok(titles.indexOf("Edit Excavate site")<titles.indexOf("Edit Site inspection"));
  const grip = title => table.getByRole("button",{name:"Move "+title,exact:true});
  const first = grip("Excavate site");
  const last = grip("Pour foundation");
  const waitForSave = async route=>{await new Promise(resolve=>setTimeout(resolve,800));await route.continue();};
  await adminPage.route("**/api/workspace/projects/*",waitForSave,{times:1});
  await last.scrollIntoViewIfNeeded();
  const start=await last.boundingBox(),end=await first.boundingBox();
  await adminPage.mouse.move(start.x+15,start.y+15);
  await adminPage.mouse.down();
  const ghost=adminPage.locator('[data-slot="drag-preview"]');
  await ghost.waitFor();
  await adminPage.waitForTimeout(230);await adminPage.screenshot({path:".artifacts/float.png"});assert.match(await ghost.textContent(),/Pour foundation/);
  await adminPage.mouse.move(end.x+15,end.y+15,{steps:10});
  await adminPage.waitForTimeout(100);
  assert.ok(Math.abs((await ghost.boundingBox()).y-end.y)<25);
  await adminPage.mouse.up();
  await ghost.waitFor({state:"hidden"});
  await table.locator('button[aria-label="Move Pour foundation"][aria-busy="true"]').waitFor();
  await table.getByRole("row").filter({hasText:"Pour foundation"}).getByText("1.1",{exact:true}).waitFor();
  await table.locator('button[aria-label="Move Pour foundation"][aria-busy="true"]').waitFor({state:"hidden"});
  await table.getByRole("row").filter({hasText:"Pour foundation"}).getByText("1.1",{exact:true}).waitFor();
  await adminPage.reload();
  await table.getByRole("row").filter({hasText:"Pour foundation"}).getByText("1.1",{exact:true}).waitFor();
  await last.press("End");
  await checkRow.getByText("2.1",{exact:true}).waitFor();
  assert.deepEqual((await pool.query("SELECT title,wbs FROM tm_task WHERE project_id=$1 ORDER BY wbs",[project.id])).rows.map(t=>[t.title,t.wbs]),[["Excavate site","1"],["Site inspection","2"],["Pour foundation","3"]]);
  const pourList=table.getByRole("group",{name:"Subtasks for Pour foundation"});
  const savedChecklist = async () => (await pool.query("SELECT subtasks FROM tm_task WHERE project_id=$1 AND title='Pour foundation'",[project.id])).rows[0].subtasks.map(item=>[item.id,item.done]);
  await adminPage.route("**/api/workspace/tasks/*",waitForSave,{times:1});
  await grip("subtask Curing").dragTo(grip("subtask Concrete check"));
  await pourList.getByRole("listitem").filter({hasText:"Curing"}).getByText("3.1",{exact:true}).waitFor();
  const spinner = table.locator('button[aria-label="Move subtask Curing"][aria-busy="true"]');
  await spinner.waitFor();
  await spinner.waitFor({state:"hidden"});
  assert.deepEqual(await savedChecklist(),[["cure",true],["pour",false]]);
  const writes=[];
  const track = request=>{if(request.method()==="PATCH")writes.push(request.url());};
  adminPage.on("request",track);
  await grip("subtask Concrete check").dragTo(checkRow.getByText("Inspect foundations",{exact:true}));
  await adminPage.waitForTimeout(300);
  adminPage.off("request",track);
  assert.deepEqual(writes,[]);
  assert.deepEqual(await savedChecklist(),[["cure",true],["pour",false]]);
  await table.getByRole("button",{name:"Edit Pour foundation",exact:true}).click();
  const editor=adminPage.getByRole("dialog",{name:"Task details",exact:true});
  await editor.getByRole("button",{name:"Move subtask Concrete check"}).dragTo(editor.getByRole("button",{name:"Move subtask Curing"}));
  assert.equal(await editor.getByLabel("Subtask 1",{exact:true}).inputValue(),"Concrete check");
  assert.deepEqual(await savedChecklist(),[["cure",true],["pour",false]]);
  await editor.getByRole("button",{name:"Save",exact:true}).click();
  await editor.waitFor({state:"hidden"});
  assert.deepEqual(await savedChecklist(),[["pour",false],["cure",true]]);
  console.log("Subtask drag, cross-parent cancellation, numbering, checks and editor save passed");
  await panel.getByRole("textbox",{name:"Search tasks in Construction Alpha",exact:true}).fill("Excavate");
  const download=adminPage.waitForEvent("download");await panel.getByRole("button",{name:"Download PDF for Construction Alpha",exact:true}).click();const pdf=await download;assert.ok(pdf.suggestedFilename().endsWith("-report.pdf"));await pdf.saveAs(".artifacts/construction-project.pdf");const report=readFileSync(".artifacts/construction-project.pdf","latin1");assert.ok(report.includes("/Title (Project report - Construction Alpha)"));assert.ok(report.includes("/Subject (Project summary, task schedule and Gantt chart)"));assert.ok([...report.matchAll(/\/Type \/Page\b/g)].length>=3,"Report includes summary, schedule and Gantt pages");await panel.getByRole("button",{name:"Clear filters",exact:true}).click();await table.getByRole("button",{name:"Edit Pour foundation",exact:true}).waitFor();
  await panel.getByRole("button",{name:"Gantt",exact:true}).click();await panel.getByRole("region",{name:"Project Gantt timeline",exact:true}).waitFor();await panel.getByRole("button",{name:/^Open Excavate site:/}).click();dialog=adminPage.getByRole("dialog",{name:"Task details",exact:true});assert.equal(await dialog.getByLabel(/^(Phase|WBS)$/).count(),0);await dialog.getByRole("button",{name:"Duplicate task",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Create a task",exact:true});assert.equal(await dialog.getByLabel(/^(Phase|WBS)$/).count(),0);await dialog.getByRole("button",{name:"Close task editor",exact:true}).click();
  console.log("Project details, manager selection, construction task creation, automatic WBS, drag and keyboard reordering, search, independent progress and full-project PDF export passed through real APIs.");
  await adminPage.getByRole("link",{name:"View Construction Alpha",exact:true}).click();
  await adminPage.waitForURL(origin+"/admin/projects/"+project.id);
  await adminPage.reload();
  const details=adminPage.getByRole("region",{name:"Project details",exact:true});
  await details.locator("strong").filter({hasText:"Installation"}).waitFor();
  const gantt=details.getByRole("region",{name:"Project Gantt timeline",exact:true});
  await gantt.waitFor();
  const taskTable=details.getByRole("region",{name:"Tasks table for Construction Alpha"});
  assert.ok((await taskTable.boundingBox()).y<(await gantt.boundingBox()).y);
  assert.equal(await adminPage.getByRole("region",{name:"Projects table"}).count(),0);
  const assertFit = async () => {
    await gantt.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const sizes=await gantt.evaluate(el=>[el.scrollWidth,el.clientWidth]);
    assert.equal(sizes[0], sizes[1], "Fit must not scroll horizontally");
  };
  for (const name of ["Client","Site address","Project dates"]) {
    await details.locator("dt").filter({hasText:name}).waitFor();
  }
  await assertFit();
  await details.getByRole("button",{name:"Days",exact:true}).click();
  assert.ok(await gantt.evaluate(el=>el.scrollWidth>el.clientWidth));
  await gantt.evaluate(el=>{el.scrollLeft=240;});
  await details.getByRole("button",{name:"Fit",exact:true}).click();
  await assertFit();
  const searchProject=details.getByRole("textbox",{name:"Search tasks in Construction Alpha"});
  await searchProject.fill("Excavate");
  await gantt.getByRole("button",{name:/^Open Excavate site:/}).waitFor();
  await assertFit();
  await searchProject.fill("");
  await adminPage.evaluate(()=>window.scrollTo(0,0));
  await adminPage.screenshot({path:".artifacts/standalone.png",fullPage:true});
  for(const width of [1752,768,390,320]){
    await adminPage.setViewportSize({width,height:840});
    await assertFit();
  }
  console.log("Gantt Fit and zoom reset passed on desktop, tablet and phone");
  await adminPage.setViewportSize({width:360,height:800});
  assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await assertFit();
  await adminPage.evaluate(()=>window.scrollTo(0,0));
  await details.locator("header").screenshot({path:".artifacts/mobile-header.png"});
  await gantt.scrollIntoViewIfNeeded();
  await adminPage.waitForTimeout(250);
  await adminPage.screenshot({path:".artifacts/standalone-mobile.png"});
  for(const theme of ["light","dark"])for(const width of [1280,390,320]) {await adminPage.setViewportSize({width,height:844});await adminPage.evaluate(theme=>{localStorage.setItem("coliconstruct-theme",theme);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:theme}));},theme);await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole("button",{name:"Construction Alpha",exact:true}).click();panel=adminPage.getByRole("region",{name:"Tasks for Construction Alpha",exact:true});await panel.getByRole("button",{name:"Edit Excavate site",exact:true}).waitFor();assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));const alignedRow=panel.getByRole("row").filter({hasText:"Site inspection"}),alignedBox=await alignedRow.locator('[data-slot="task-checklist-progress"]').boundingBox(),alignedNumber=await alignedRow.getByText("2",{exact:true}).boundingBox();await adminPage.screenshot({path:`.artifacts/project-row-align-${theme}-${width}.png`,animations:"disabled"});assert.ok(Math.abs((alignedBox.y+alignedBox.height/2)-(alignedNumber.y+alignedNumber.height/2))<4,JSON.stringify({width,theme,alignedBox,alignedNumber}));assert.equal(await alignedRow.getByRole("checkbox",{name:"Complete Inspect foundations",exact:true}).count(),1);await adminPage.screenshot({path:`.artifacts/construction-${theme}-${width}.png`,animations:"disabled"});await adminPage.getByRole("button",{name:"Edit Construction Alpha",exact:true}).click();dialog=adminPage.getByRole("dialog",{name:"Edit project details",exact:true});assert.equal(await dialog.getByRole("button",{name:"Client",exact:true}).innerText(),"Coliconstruct client");assert.equal(await dialog.getByLabel("Project status",{exact:true}).inputValue(),"In progress");const footer=await dialog.getByRole("button",{name:"Save project",exact:true}).boundingBox();assert.ok(footer.y>=0&&footer.y+footer.height<=844);await adminPage.screenshot({path:`.artifacts/construction-modal-${theme}-${width}.png`,animations:"disabled"});await dialog.getByRole("button",{name:"Close project editor",exact:true}).click();}

  const legacyResponse=await adminPage.request.post(`${origin}/api/workspace/projects`,{headers:{Origin:origin},data:{name:'Legacy project',construction:false}});assert.equal(legacyResponse.status(),201);const legacy=await legacyResponse.json();await adminPage.goto(`${origin}/admin/projects`);await adminPage.getByRole('button',{name:'Legacy project',exact:true}).click();const legacyPanel=adminPage.getByRole('region',{name:'Tasks for Legacy project',exact:true});await legacyPanel.getByRole('heading',{name:'No tasks yet',exact:true}).waitFor();await legacyPanel.getByRole('button',{name:'Add task to Legacy project',exact:true}).click();dialog=adminPage.getByRole('dialog',{name:'Create a task',exact:true});await dialog.getByRole('textbox',{name:'Task name',exact:true}).fill('Legacy project work');await dialog.getByRole('button',{name:'Create task',exact:true}).click();await dialog.waitFor({state:'hidden'});await legacyPanel.getByRole('button',{name:'Edit Legacy project work',exact:true}).waitFor();assert.equal((await pool.query('SELECT construction FROM tm_project WHERE id=$1',[legacy.id])).rows[0].construction,false);await adminPage.getByRole('button',{name:'Edit Legacy project',exact:true}).click();dialog=adminPage.getByRole('dialog',{name:'Edit project details',exact:true});assert.equal(await dialog.getByRole('checkbox',{name:/Construction planning/}).count(),0);assert.equal(await dialog.getByLabel('Site address',{exact:true}).count(),0);await dialog.getByRole('button',{name:'Save project',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal((await pool.query('SELECT construction FROM tm_project WHERE id=$1',[legacy.id])).rows[0].construction,false);
  console.log('Every project uses automatic numbering, including legacy projects with construction disabled. Create defaults to Planning, edit retains manual status, and site details persist.');
  assert.deepEqual(errors,[]);console.log("Project forms, reorder controls and progress fit desktop/390/320 in both themes. Existing records and manual project status survive reload. Ephemeral database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
