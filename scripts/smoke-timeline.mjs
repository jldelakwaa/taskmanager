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
  async function openTimeline(page,date="2026-12-13") {
    await page.goto(`${origin}/tasks`);
    await page.getByLabel("Calendar month",{exact:true}).fill(date.slice(0,7));
    await page.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:`View tasks for ${date}`,exact:true}).click();
    const day=page.getByRole("dialog").filter({has:page.getByRole("tablist",{name:"Day task view",exact:true})});
    await day.getByRole("tab",{name:"Timeline",exact:true}).click();
    return {day,region:day.getByRole("region",{name:"Hourly task timeline",exact:true}),canvas:day.getByLabel("Select task hours",{exact:true})};
  }
  async function range(page,ctx,start,end,{cancel=false}={}) {
    await ctx.region.evaluate((node,minute)=>node.scrollTop=Math.max(0,minute-90),Math.min(start,end));
    const box=await ctx.canvas.boundingBox(),view=await ctx.region.boundingBox();
    const x=box.x+box.width-20;
    const startY=box.y+start+1,endY=box.y+end+1;
    assert.ok(startY>view.y+2&&startY<view.y+view.height-2,JSON.stringify({startY,view}));
    await page.mouse.move(x,startY);await page.mouse.down();
    if(start!==end) await page.mouse.move(x,endY,{steps:10});
    if(cancel)await page.keyboard.press("Escape");
    await page.mouse.up();
    if(cancel) {assert.equal(await page.getByRole("dialog",{name:"Create a task",exact:true}).count(),0);assert.equal(await ctx.day.isVisible(),true);return;}
    const editor=page.getByRole("dialog",{name:"Create a task",exact:true});await editor.waitFor();return editor;
  }
  async function checkFields(editor,{date="2026-12-13",endDate=date,time,endTime}) {
    assert.equal(await editor.getByLabel("Start date",{exact:true}).inputValue(),date);assert.equal(await editor.getByLabel("End date",{exact:true}).inputValue(),endDate);
    assert.equal(await editor.getByLabel("Start time",{exact:true}).inputValue(),time);assert.equal(await editor.getByLabel("End time",{exact:true}).inputValue(),endTime);
    assert.equal(await editor.locator('[name="time"]').getAttribute("data-slot"),"time-picker");assert.equal(await editor.locator('[name="time"]').getAttribute("step"),"60");
  }
  for(const theme of ["light","dark"]) {
    await adminPage.evaluate(value=>{localStorage.setItem("coliconstruct-theme",value);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:value}));},theme);
    await adminPage.setViewportSize({width:1280,height:900});
    let ctx=await openTimeline(adminPage);
    let editor=await range(adminPage,ctx,540,630);await checkFields(editor,{time:"09:00",endTime:"10:30"});
    await adminPage.screenshot({path:`.artifacts/timeline-create-${theme}.png`,animations:"disabled"});
    await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
    editor=await range(adminPage,ctx,630,540);await checkFields(editor,{time:"09:00",endTime:"10:30"});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
    editor=await range(adminPage,ctx,545,545);await checkFields(editor,{time:"09:00",endTime:"10:00"});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
    await range(adminPage,ctx,540,630,{cancel:true});
    editor=await range(adminPage,ctx,1410,1440);await checkFields(editor,{time:"23:30",endTime:"00:00",endDate:"2026-12-14"});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
    await ctx.region.evaluate(node=>node.scrollTop=450);
    const initialScroll=await ctx.region.evaluate(node=>node.scrollTop),grid=await ctx.canvas.boundingBox(),viewport=await ctx.region.boundingBox();
    await adminPage.mouse.move(grid.x+grid.width-20,grid.y+540);await adminPage.mouse.down();await adminPage.mouse.move(grid.x+grid.width-20,viewport.y+viewport.height-5,{steps:8});
    await adminPage.waitForFunction(({initial})=>document.querySelector('[aria-label="Hourly task timeline"]').scrollTop>initial+90,{initial:initialScroll});
    await adminPage.keyboard.press("Escape");await adminPage.mouse.up();assert.equal(await ctx.day.isVisible(),true);assert.equal(await adminPage.getByRole("dialog",{name:"Create a task",exact:true}).count(),0);
    await ctx.day.getByRole("button",{name:"New task",exact:true}).click();editor=adminPage.getByRole("dialog",{name:"Create a task",exact:true});await checkFields(editor,{time:"",endTime:""});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
    await ctx.day.getByRole("button",{name:"Close day tasks",exact:true}).click();
    for(const width of [390,320]) {
      await adminPage.setViewportSize({width,height:844});ctx=await openTimeline(adminPage);
      const hour=ctx.day.getByRole("button",{name:"Create task at 09:00",exact:true});await hour.scrollIntoViewIfNeeded();await hour.focus();await hour.press("Enter");
      editor=adminPage.getByRole("dialog",{name:"Create a task",exact:true});await checkFields(editor,{time:"09:00",endTime:"10:00"});
      assert.ok(await editor.evaluate(node=>node.scrollWidth<=node.clientWidth));await adminPage.screenshot({path:`.artifacts/timeline-time-picker-${theme}-${width}.png`,animations:"disabled"});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
      await ctx.day.getByRole("button",{name:"Close day tasks",exact:true}).click();
    }
  }
  console.log("Quarter-hour forward/reverse selection, click default, midnight, Escape, edge scrolling, blank all-day defaults and keyboard/mobile hour creation passed in both themes.");
  await adminPage.setViewportSize({width:1280,height:900});const ctx=await openTimeline(adminPage);let editor=await range(adminPage,ctx,540,630);
  await editor.getByLabel("Task name",{exact:true}).fill("Timeline selected work");
  await editor.getByRole("button",{name:"Assignee",exact:true}).click();const people=adminPage.getByRole("dialog",{name:"Choose an assignee",exact:true});await people.getByRole("button",{name:/Seed Member/}).click();
  await editor.getByRole("button",{name:"Create task",exact:true}).click();await editor.waitFor({state:"hidden"});
  const saved=(await pool.query("SELECT scheduled_start,scheduled_end,all_day_date FROM tm_task WHERE title='Timeline selected work'")).rows[0];assert.equal(new Date(saved.scheduled_start).toISOString(),"2026-12-13T01:00:00.000Z");assert.equal(new Date(saved.scheduled_end).toISOString(),"2026-12-13T02:30:00.000Z");assert.equal(saved.all_day_date,null);
  const event=ctx.day.locator('[data-timeline-task]');assert.equal(await event.count(),1);await event.getByRole("button",{name:/Timeline selected work/}).click();const details=adminPage.getByRole("dialog",{name:"Task details",exact:true});await checkFields(details,{time:"09:00",endTime:"10:30"});await details.getByRole("button",{name:"Close task editor",exact:true}).click();assert.equal(await ctx.day.isVisible(),true);
  await adminPage.reload();const reload=await openTimeline(adminPage);await reload.day.locator('[data-timeline-task]').getByRole("button",{name:/Timeline selected work/}).click();editor=adminPage.getByRole("dialog",{name:"Task details",exact:true});await checkFields(editor,{time:"09:00",endTime:"10:30"});await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
  await login(memberPage,member.email);const memberTimeline=await openTimeline(memberPage);await memberTimeline.day.locator('[data-timeline-task]').getByRole("button",{name:/Timeline selected work/}).click();const memberDetails=memberPage.getByRole("dialog",{name:"Task details",exact:true});await memberDetails.getByRole("button",{name:"View task details and schedule",exact:true}).click();assert.equal(await memberDetails.locator('[name="time"]').isDisabled(),true);await memberDetails.getByRole("button",{name:"Close task editor",exact:true}).click();
  editor=await range(memberPage,memberTimeline,660,720);await checkFields(editor,{time:"11:00",endTime:"12:00"});assert.equal(await editor.getByRole("button",{name:"Assignee",exact:true}).count(),0);await editor.getByRole("button",{name:"Close task editor",exact:true}).click();
  assert.deepEqual(errors,[]);console.log("Timeline creation persists Manila times through the API/database/reload; event clicks and Member edit/create permissions remain intact. Isolated database only.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
