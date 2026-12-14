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
  const fixture=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Cold opening task",description:"Existing description stays intact.",assigneeId:admin.id,allDayDate:"2026-12-16"}});assert.equal(fixture.status(),201);
  const other=await adminPage.request.post(`${origin}/api/workspace/tasks`,{headers:{Origin:origin},data:{title:"Other member task",assigneeId:member.id,allDayDate:"2026-12-16"}});assert.equal(other.status(),201);
  await adminPage.goto(`${origin}/tasks`);await adminPage.getByLabel("Calendar month",{exact:true}).fill("2026-12");
  await adminPage.evaluate(()=>window.taskShell=document.querySelector(".workspace-app"));
  let blocking=false,release,seen;let held,started;const javascript=[];
  function holdChunks(){blocking=true;held=new Promise(resolve=>release=resolve);started=new Promise(resolve=>seen=resolve);}
  async function releaseChunks(){blocking=false;release();await adminPage.waitForLoadState("networkidle");}
  await adminPage.route("**/_next/static/**/*.js",async route=>{if(blocking){javascript.push(route.request().url());seen();await held;}return route.continue();});
  const dataReads=[];adminPage.on("request",req=>{if(req.method()==="GET"&&new URL(req.url()).pathname.startsWith("/api/workspace"))dataReads.push(req.url());});
  async function checkShell(){assert.equal(await adminPage.evaluate(()=>window.taskShell===document.querySelector(".workspace-app")),true);assert.equal(await adminPage.locator(".workspace-app").isVisible(),true);assert.equal(await adminPage.locator(".page-loading:visible").count(),0);}
  holdChunks();await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Cold opening task",exact:true}).click();
  await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error("No editor chunk was requested")),8000))]);
  const details=adminPage.getByRole("dialog",{name:"Task details",exact:true});await details.waitFor();await details.getByRole("status").filter({hasText:"Loading description editor"}).waitFor();await checkShell();
  await details.getByLabel("Task name",{exact:true}).fill("Unsaved title while loading");await adminPage.screenshot({path:".artifacts/task-editor-cold-load.png",animations:"disabled"});
  await releaseChunks();await details.getByRole("textbox",{name:"Description",exact:true}).waitFor();assert.equal(await details.getByLabel("Task name",{exact:true}).inputValue(),"Unsaved title while loading");assert.match(await details.getByRole("textbox",{name:"Description",exact:true}).innerText(),/Existing description stays intact/);await checkShell();await details.getByRole("button",{name:"Close task editor",exact:true}).click();
  holdChunks();await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"View tasks for 2026-12-16",exact:true}).click();
  await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(new Error("No day dialog chunk was requested")),8000))]);
  await adminPage.getByRole("status").filter({hasText:"Loading day tasks"}).waitFor();await checkShell();await adminPage.screenshot({path:".artifacts/day-dialog-cold-load.png",animations:"disabled"});
  await adminPage.getByRole("button",{name:"Close day tasks",exact:true}).click();await releaseChunks();assert.equal(await adminPage.getByRole("button",{name:"Close day tasks",exact:true}).count(),0);await checkShell();assert.deepEqual(dataReads,[]);assert.ok(javascript.length>=2);
  console.log("Delayed first-load editor/day chunks stay inside local modal boundaries, preserve the workspace and draft, and allow cancelling the day load without data refetches.");
  for(const theme of ["light","dark"]){
    await adminPage.evaluate(value=>{localStorage.setItem("coliconstruct-theme",value);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:value}));},theme);
    for(const width of [1280,390,320]){
      await adminPage.setViewportSize({width,height:844});await adminPage.goto(`${origin}/tasks`);const modes=adminPage.getByRole("group",{name:"Task view",exact:true});await modes.getByRole("button",{name:"Table",exact:true}).click();
      const monthly=adminPage.getByRole("region",{name:"Monthly task list",exact:true}),monthHeader=monthly.locator('[data-slot="task-table-card-header"]');await monthly.waitFor();const nav=monthly.getByRole("group",{name:"Task month navigation",exact:true});const hb=await monthHeader.boundingBox(),nb=await nav.boundingBox();assert.ok(nb.y-hb.y<=9&&hb.y+hb.height-nb.y-nb.height<=9,JSON.stringify({hb,nb}));if(width>=768)assert.ok(hb.height<=58);
      const table=monthly.getByRole("region",{name:"Tasks table",exact:true});assert.equal(await table.locator("tbody tr").count(),2);assert.ok(Math.abs((await table.boundingBox()).y-(hb.y+hb.height))<=1);
      await adminPage.getByRole("button",{name:"My tasks",exact:true}).click();assert.equal(await table.locator("tbody tr").count(),1);await adminPage.getByRole("button",{name:"My tasks",exact:true}).click();
      await adminPage.getByRole("button",{name:"Unassigned",exact:true}).click();await table.getByText("No matching tasks",{exact:true}).waitFor();await adminPage.getByRole("button",{name:"Unassigned",exact:true}).click();
      await adminPage.screenshot({path:`.artifacts/month-card-${theme}-${width}.png`,animations:"disabled"});
      const headerClass=await monthHeader.getAttribute("class");await modes.getByRole("button",{name:"Daily",exact:true}).click();await adminPage.getByLabel("Daily date",{exact:true}).fill("2026-12-16");
      const cards=adminPage.locator('[data-slot="task-table-card"]');assert.equal(await cards.count(),2);assert.equal(await cards.first().locator('[data-slot="task-table-card-header"]').getAttribute("class"),headerClass);
      assert.equal(await adminPage.getByRole("button",{name:"Export PDF",exact:true}).count(),1);assert.equal(await adminPage.getByRole("button",{name:/Export PDF for/}).count(),0);
      assert.ok(await adminPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await adminPage.screenshot({path:`.artifacts/daily-card-${theme}-${width}.png`,animations:"disabled"});
    }
  }
  assert.equal((await pool.query("SELECT title FROM tm_task WHERE id=$1",[(await fixture.json()).id])).rows[0].title,"Cold opening task");assert.deepEqual(errors,[]);
  console.log("Compact monthly controls, matching monthly/daily table cards, assignment shortcuts and one Daily PDF action passed in both themes at desktop/390/320. No UI business writes.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
