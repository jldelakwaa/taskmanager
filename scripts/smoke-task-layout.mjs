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


  await pool.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES('smoke-company',$1,'Member',true) ON CONFLICT(workspace_id,user_id) DO UPDATE SET active=true",[member.id]);
  await login(adminPage,admin.email);
  const fixture=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Cold opening task",color:"#19a7ce",status:"In progress",priority:"Low",endDate:"2026-12-16",description:"Existing description stays intact.",assigneeId:admin.id,allDayDate:"2026-12-16"}});assert.equal(fixture.status(),201);
  const other=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Other member task",color:"green",status:"On Hold",priority:"High",endDate:"2026-12-16",assigneeId:member.id,allDayDate:"2026-12-16"}});assert.equal(other.status(),201);
  await adminPage.goto(`${origin}/tasks`);await adminPage.getByLabel("Calendar month",{exact:true}).fill("2026-12");
  const calendarRefresh=adminPage.getByRole("button",{name:"Refresh data",exact:true});assert.equal(await calendarRefresh.count(),1);assert.equal(await adminPage.getByRole("button",{name:"Refresh Philippine holidays",exact:true}).count(),0);await adminPage.waitForFunction(()=>!document.querySelector('[aria-label="Refresh data"]').disabled);
  const snapshotRefresh=adminPage.waitForResponse(response=>new URL(response.url()).pathname==="/api/workspace/snapshot");const holidaysRefresh=adminPage.waitForResponse(response=>new URL(response.url()).pathname==="/api/holidays"&&new URL(response.url()).searchParams.get("refresh")==="1");await calendarRefresh.click();assert.equal((await snapshotRefresh).status(),200);assert.equal((await holidaysRefresh).status(),200);await adminPage.getByRole("status").filter({hasText:"Holidays updated"}).waitFor();
  await adminPage.evaluate(()=>window.taskShell=document.querySelector(".workspace-app"));
  let blocking=false,release,seen;let held,started;const javascript=[];
  function holdChunks(){blocking=true;held=new Promise(resolve=>release=resolve);started=new Promise(resolve=>seen=resolve);}
  async function releaseChunks(){blocking=false;release();await adminPage.waitForLoadState("networkidle");}
  await adminPage.route("**/_next/static/**/*.js",async route=>{if(blocking){javascript.push(route.request().url());seen();await held;}return route.continue();});
  const dataReads=[];adminPage.on("request",req=>{if(req.method()==="GET"&&new URL(req.url()).pathname.startsWith("/api/workspace"))dataReads.push(req.url());});
  async function checkShell(){assert.equal(await adminPage.evaluate(()=>window.taskShell===document.querySelector(".workspace-app")),true);assert.equal(await adminPage.locator(".workspace-app").isVisible(),true);assert.equal(await adminPage.locator(".page-loading:visible").count(),0);}
  holdChunks();await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Cold opening task",exact:true}).click();
  await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error("No editor chunk was requested")),8000))]);
  const details=adminPage.getByRole("dialog",{name:"Task details",exact:true});await details.waitFor();const descriptionHeightBefore=await details.getByRole("status").filter({hasText:"Loading description editor"}).locator("..").evaluate(node=>node.offsetHeight);await details.getByRole("status").filter({hasText:"Loading description editor"}).waitFor();await checkShell();
  await details.getByLabel("Task name",{exact:true}).fill("Unsaved title while loading");await adminPage.screenshot({path:".artifacts/task-editor-cold-load.png",animations:"disabled"});
  await releaseChunks();await details.getByRole("textbox",{name:"Description",exact:true}).waitFor();assert.equal(await details.getByLabel("Task name",{exact:true}).inputValue(),"Unsaved title while loading");assert.match(await details.getByRole("textbox",{name:"Description",exact:true}).innerText(),/Existing description stays intact/);const descriptionHeightAfter=await details.getByRole("textbox",{name:"Description",exact:true}).locator("../..").evaluate(node=>node.offsetHeight);assert.ok(Math.abs(descriptionHeightBefore-descriptionHeightAfter)<=1,JSON.stringify({descriptionHeightBefore,descriptionHeightAfter}));await checkShell();await details.getByRole("button",{name:"Close task editor",exact:true}).click();
  holdChunks();await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"View tasks for 2026-12-16",exact:true}).click();
  await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error("No day dialog chunk was requested")),8000))]);
  await adminPage.getByRole("status").filter({hasText:"Loading day tasks"}).waitFor();await checkShell();await adminPage.screenshot({path:".artifacts/day-dialog-cold-load.png",animations:"disabled"});
  await adminPage.getByRole("button",{name:"Close day tasks",exact:true}).click();await releaseChunks();assert.equal(await adminPage.getByRole("button",{name:"Close day tasks",exact:true}).count(),0);await checkShell();assert.deepEqual(dataReads,[]);assert.ok(javascript.length>=2);
  console.log("Delayed first-load editor/day chunks stay inside local modal boundaries, preserve the workspace and draft, and allow cancelling the day load without data refetches.");
  async function checkTaskShortcut(button) {
    await button.waitFor();
    assert.equal(await button.innerText(), "Task");
    assert.equal(await button.locator("svg.lucide-plus").count(), 1);
    assert.equal(await button.getAttribute("data-variant"), "default");
    assert.equal(await button.getAttribute("title"), await button.getAttribute("aria-label"));
    assert.equal(await button.evaluate(element => {
      const probe = document.createElement("span");
      probe.style.backgroundColor = "var(--primary)";
      element.append(probe);
      const primary = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return getComputedStyle(element).backgroundColor === primary;
    }), true, "Task creation uses the theme's primary background");
  }
  for(const theme of ["light","dark"]){
    await adminPage.evaluate(value=>{localStorage.setItem("coliconstruct-theme",value);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:value}));},theme);
    for(const width of [1280,390,320]){
      await adminPage.setViewportSize({width,height:844});await adminPage.goto(`${origin}/tasks`);const modes=adminPage.getByRole("group",{name:"Task view",exact:true});await modes.getByRole("button",{name:"Table",exact:true}).click();
      await adminPage.mouse.move(0, 0);
      await checkTaskShortcut(adminPage.getByRole("toolbar", {name:"Task table actions"}).getByRole("button", {name:"Add task",exact:true}));
      await modes.getByRole("button",{name:"Board",exact:true}).click();
      await checkTaskShortcut(adminPage.getByRole("button",{name:"Add task to To do",exact:true}));
      await modes.getByRole("button",{name:"Table",exact:true}).click();
      const monthlyUserX=(await adminPage.locator("[data-header-user]").boundingBox()).x;
      const monthly=adminPage.getByRole("region",{name:"Monthly task list",exact:true});await monthly.waitFor();const nav=adminPage.getByRole("group",{name:"Task month navigation",exact:true});
      assert.equal(await monthly.getByRole("group",{name:"Task month navigation",exact:true}).count(),0);assert.equal(await monthly.locator('[data-slot="task-table-card-header"]').count(),0);
      const nb=await nav.boundingBox(),ab=await adminPage.getByRole("toolbar",{name:"Task table actions",exact:true}).boundingBox(),cb=await monthly.boundingBox();assert.ok(ab.y>=nb.y+nb.height,JSON.stringify({theme,width,nav:nb,actions:ab}));assert.ok(cb.y>=ab.y+ab.height&&cb.y-ab.y-ab.height<=13);
      assert.equal(await adminPage.getByRole("button",{name:/Expand page header|Shrink page header/}).count(),0);assert.equal(await adminPage.getByLabel("Task month",{exact:true}).inputValue(),"December 2026");
      const table=monthly.getByRole("region",{name:"Tasks table",exact:true});assert.equal(await table.locator("tbody tr").count(),2);
      await adminPage.getByRole("button",{name:"My tasks",exact:true}).click();assert.equal(await table.locator("tbody tr").count(),1);await adminPage.getByRole("button",{name:"My tasks",exact:true}).click();
      await adminPage.getByRole("button",{name:"Unassigned",exact:true}).click();await table.getByText("No matching tasks",{exact:true}).waitFor();await adminPage.getByRole("button",{name:"Unassigned",exact:true}).click();
      if(width < 768) {
        assert.ok(await table.evaluate(el => el.scrollWidth <= el.clientWidth), "All task fields fit without sideways scrolling");
      }
      const row=table.getByRole("row").filter({hasText:"Cold opening task"});assert.equal(await table.getByRole("columnheader",{name:"Scheduled date",exact:true}).count(),0);assert.equal(await table.getByRole("columnheader").count(),7);assert.equal(await row.getByLabel("Task schedule",{exact:true}).locator('[data-slot="badge"]').count(),2);
      assert.equal(await row.locator('[data-task-accent]').count(),0);assert.equal(await row.getByText("No project",{exact:true}).count(),0);assert.ok((await table.locator("thead").getAttribute("class")).includes("bg-shell-header"));
      assert.equal(await row.getByRole("combobox",{name:"Status for Cold opening task",exact:true}).getAttribute("data-appearance"),"inline");assert.equal(await row.getByRole("combobox",{name:"Priority for Cold opening task",exact:true}).getAttribute("data-appearance"),"inline");
      if(width===1280){
        for(const status of ["To do","In progress","Done","In progress"]){
          const saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));
          await row.getByRole("combobox",{name:"Status for Cold opening task",exact:true}).click();await adminPage.getByRole("option",{name:status,exact:true}).click();assert.equal((await saved).status(),200);await row.getByText(status,{exact:true}).waitFor();
          if(status==="Done"){assert.ok(!(await row.getAttribute("class")).includes("task-complete"));assert.equal((await pool.query("SELECT status FROM tm_task WHERE title='Cold opening task'")).rows[0].status,"Done");await adminPage.screenshot({path:`.artifacts/table-completed-${theme}.png`,animations:"disabled"});}
        }
        for(const priority of ["High","Low"]){const saved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));await row.getByRole("combobox",{name:"Priority for Cold opening task",exact:true}).click();await adminPage.getByRole("option",{name:priority,exact:true}).click();assert.equal((await saved).status(),200);await row.getByText(priority,{exact:true}).waitFor();}
      }
      await row.getByRole("button",{name:"Edit end date for Cold opening task",exact:true}).click();
      const dateEditor=adminPage.getByRole("dialog",{name:"Edit end date",exact:true});await dateEditor.waitFor();assert.equal(await adminPage.getByRole("dialog",{name:"Task details",exact:true}).count(),0);assert.equal(await dateEditor.getByLabel("End date",{exact:true}).inputValue(),"2026-12-16");await dateEditor.getByLabel("End date",{exact:true}).fill("2026-12-15");await dateEditor.getByRole("button",{name:"Save",exact:true}).click();assert.match(await dateEditor.getByLabel("End date",{exact:true}).evaluate(node=>node.validationMessage),/on or after/);
      await dateEditor.getByLabel("End date",{exact:true}).fill("2026-12-17");const deadlineSaved=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));await dateEditor.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await deadlineSaved).status(),200);await dateEditor.waitFor({state:"hidden"});assert.equal((await pool.query("SELECT due_date::text AS due FROM tm_task WHERE title='Cold opening task'")).rows[0].due,"2026-12-17");
      await row.getByRole("button",{name:"Edit end date for Cold opening task",exact:true}).click();await dateEditor.getByLabel("End date",{exact:true}).fill("2026-12-16");const deadlineReset=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));await dateEditor.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await deadlineReset).status(),200);await dateEditor.waitFor({state:"hidden"});
      await row.getByRole("button",{name:"Edit start date for Cold opening task",exact:true}).click();
      const schedule=adminPage.getByRole("dialog",{name:"Edit start date",exact:true});await schedule.waitFor();await schedule.getByLabel("Start time",{exact:true}).fill("09:00");await schedule.getByLabel("End time",{exact:true}).fill("08:00");await schedule.getByRole("button",{name:"Save",exact:true}).click();assert.equal(await schedule.getByLabel("End time",{exact:true}).evaluate(node=>node.validationMessage),"End must be after start.");
      await schedule.getByLabel("End time",{exact:true}).fill("10:30");
      const failSave=route=>route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Temporary test interruption"})});await adminPage.route("**/api/workspace/tasks/*",failSave);await schedule.getByRole("button",{name:"Save",exact:true}).click();await schedule.getByRole("alert").waitFor();assert.equal(await schedule.getByLabel("End time",{exact:true}).inputValue(),"10:30");await adminPage.unroute("**/api/workspace/tasks/*",failSave);
      await adminPage.waitForFunction(button => {
        const rect = button.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
      }, await schedule.getByRole("button",{name:"Save",exact:true}).elementHandle(), {timeout:5000});
      await adminPage.screenshot({path:`.artifacts/schedule-popover-${theme}-${width}.png`,animations:"disabled"});
      let releaseSave;const saveGate=new Promise(resolve=>releaseSave=resolve);const delaySave=async route=>{await saveGate;await route.continue();};await adminPage.route("**/api/workspace/tasks/*",delaySave);
      const savedSchedule=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));await schedule.getByRole("button",{name:"Save",exact:true}).click();await schedule.getByRole("button",{name:"Saving…",exact:true}).waitFor();await adminPage.keyboard.press("Escape");assert.equal(await schedule.count(),1);releaseSave();assert.equal((await savedSchedule).status(),200);await schedule.waitFor({state:"hidden"});await adminPage.unroute("**/api/workspace/tasks/*",delaySave);
      const scheduleRow=(await pool.query("SELECT scheduled_start,scheduled_end FROM tm_task WHERE title='Cold opening task'")).rows[0];assert.equal(new Date(scheduleRow.scheduled_start).toISOString(),"2026-12-16T01:00:00.000Z");assert.equal(new Date(scheduleRow.scheduled_end).toISOString(),"2026-12-16T02:30:00.000Z");
      await row.getByRole("button",{name:"Edit start date for Cold opening task",exact:true}).click();const reopened=adminPage.getByRole("dialog",{name:"Edit start date",exact:true});await reopened.getByLabel("Start time",{exact:true}).fill("");await reopened.getByLabel("End time",{exact:true}).fill("");const resetSchedule=adminPage.waitForResponse(response=>response.request().method()==="PATCH"&&new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));await reopened.getByRole("button",{name:"Save",exact:true}).click();assert.equal((await resetSchedule).status(),200);await reopened.waitFor({state:"hidden"});
      await row.getByRole("button",{name:"Edit Cold opening task",exact:true}).click();const editor=adminPage.getByRole("dialog",{name:"Task details",exact:true});const add=editor.getByRole("button",{name:"Add subtask",exact:true});await add.scrollIntoViewIfNeeded();assert.equal(await add.innerText(),"");assert.equal(await add.getAttribute("data-variant"),"success-ghost");assert.equal(await add.getAttribute("title"),"Add subtask");await add.click();const step=editor.getByRole("textbox",{name:"Subtask 1",exact:true});await adminPage.waitForFunction(node=>document.activeElement===node,await step.elementHandle());await step.fill("Unsaved subtask");const remove=editor.getByRole("button",{name:"Remove subtask 1",exact:true});assert.equal(await remove.getAttribute("data-variant"),"destructive-ghost");assert.equal(await remove.getAttribute("title"),"Remove subtask 1");const inputBox=await step.boundingBox(),removeBox=await remove.boundingBox();assert.ok(Math.abs(inputBox.y+inputBox.height/2-removeBox.y-removeBox.height/2)<1);await adminPage.screenshot({path:`.artifacts/subtask-buttons-${theme}-${width}.png`,animations:"disabled"});await remove.click();assert.equal(await editor.getByRole("textbox",{name:"Subtask 1",exact:true}).count(),0);await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
      await adminPage.screenshot({path:`.artifacts/month-card-${theme}-${width}.png`,animations:"disabled"});
      const cardClass=await monthly.getAttribute("class");await modes.getByRole("button",{name:"Daily",exact:true}).click();await adminPage.getByLabel("Daily date",{exact:true}).fill("2026-12-16");
      assert.ok(Math.abs(monthlyUserX-(await adminPage.locator("[data-header-user]").boundingBox()).x)<1);
      const cards=adminPage.locator('[data-slot="task-table-card"]');assert.equal(await cards.count(),2);assert.equal(await cards.first().getAttribute("class"),cardClass);assert.equal(await cards.locator('[data-slot="task-table-card-header"]').count(),0);const dailyGroup=adminPage.getByRole("region",{name:"Daily tasks for Seed Admin",exact:true});const dailyGroupCard=dailyGroup.locator('[data-slot="task-table-card"]');assert.equal(await dailyGroupCard.getByRole("button",{name:"Add task",exact:true}).count(),0);const addBox=await dailyGroup.getByRole("button",{name:"Add task",exact:true}).boundingBox();assert.ok(addBox.y+addBox.height<=(await dailyGroupCard.boundingBox()).y);
      await adminPage.mouse.move(0, 0);
      await checkTaskShortcut(dailyGroup.getByRole("button",{name:"Add task",exact:true}));
      assert.equal(await adminPage.getByLabel("Daily date",{exact:true}).inputValue(),"December 16, 2026");
      await adminPage.getByRole("button",{name:"Previous day",exact:true}).click();assert.equal(await adminPage.getByLabel("Daily date",{exact:true}).inputValue(),"December 15, 2026");await adminPage.getByRole("button",{name:"Next day",exact:true}).click();
      await adminPage.getByLabel("Daily date",{exact:true}).fill("September 30, 2026");assert.equal(await adminPage.getByLabel("Daily date",{exact:true}).getAttribute("data-period-value"),"2026-09-30");assert.ok(await adminPage.getByLabel("Daily date",{exact:true}).evaluate(node=>node.scrollWidth<=node.clientWidth+1));
      await adminPage.getByLabel("Daily date",{exact:true}).fill("2026-12-16");await adminPage.getByLabel("Daily date",{exact:true}).fill("February 31, 2026");await adminPage.getByLabel("Daily date",{exact:true}).press("Tab");assert.equal(await adminPage.getByLabel("Daily date",{exact:true}).inputValue(),"December 16, 2026");
      if(theme==="light"&&width===1280){
        await adminPage.evaluate(()=>{window.originalPeriodPicker=HTMLInputElement.prototype.showPicker;HTMLInputElement.prototype.showPicker=function(){window.periodPickerOpened={type:this.type,value:this.value};};});
        await adminPage.getByRole("button",{name:"Choose daily date",exact:true}).click();assert.deepEqual(await adminPage.evaluate(()=>window.periodPickerOpened),{type:"date",value:"2026-12-16"});
        await adminPage.evaluate(()=>HTMLInputElement.prototype.showPicker=window.originalPeriodPicker);
      }

      assert.equal(await adminPage.locator("header.workspace-topbar").getByRole("button",{name:"Refresh data",exact:true}).count(),0);await adminPage.getByRole("group",{name:"Daily date navigation",exact:true}).getByRole("button",{name:"Refresh data",exact:true}).click();
      assert.equal(await adminPage.getByRole("button",{name:"Export PDF",exact:true}).count(),1);assert.equal(await adminPage.getByRole("button",{name:/Export PDF for/}).count(),0);
      assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await adminPage.screenshot({path:`.artifacts/daily-card-${theme}-${width}.png`,animations:"disabled"});
    }
  }
  await adminPage.setViewportSize({width:1280,height:900});const late=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Overdue visual check",assigneeId:admin.id,allDayDate:"2026-12-01",endDate:"2026-12-01"}});assert.equal(late.status(),201);await adminPage.goto(`${origin}/tasks`);await adminPage.getByRole("group",{name:"Task view",exact:true}).getByRole("button",{name:"Table",exact:true}).click();await adminPage.getByRole("row").filter({hasText:"Overdue visual check"}).getByTitle("End: Dec 1, 2026 · Overdue",{exact:true}).waitFor();
  await login(memberPage,member.email);await memberPage.goto(`${origin}/tasks`);await memberPage.getByRole("group",{name:"Task view",exact:true}).getByRole("button",{name:"Table",exact:true}).click();assert.equal(await memberPage.getByRole("combobox",{name:"Priority for Other member task",exact:true}).count(),0);assert.equal(await memberPage.getByRole("button",{name:"Edit end date for Other member task",exact:true}).count(),0);assert.equal(await memberPage.getByRole("button",{name:"Edit start date for Other member task",exact:true}).count(),0);await memberPage.getByRole("combobox",{name:"Status for Other member task",exact:true}).click();await memberPage.getByRole("option",{name:"In progress",exact:true}).click();await memberPage.getByRole("row").filter({hasText:"Other member task"}).getByText("In progress",{exact:true}).waitFor();assert.equal((await pool.query("SELECT status FROM tm_task WHERE title='Other member task'")).rows[0].status,"In progress");await memberPage.getByRole("button",{name:"Edit Other member task",exact:true}).click();const progress=memberPage.getByRole("dialog",{name:"Task details",exact:true});assert.equal(await progress.getByRole("button",{name:"Add subtask",exact:true}).count(),0);await progress.getByRole("button",{name:"Close task editor",exact:true}).click();
  assert.equal((await pool.query("SELECT title FROM tm_task WHERE id=$1",[(await fixture.json()).id])).rows[0].title,"Cold opening task");assert.deepEqual(errors,[]);
  console.log("Compact monthly controls, matching monthly/daily table cards, assignment shortcuts and one Daily PDF action passed in both themes at desktop/390/320. Isolated database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
