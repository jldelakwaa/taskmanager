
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
import { bootstrapWorkspace, mutateRecord } from "../lib/workspace-store.mjs";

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
  await pool.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES('smoke-company',$1,'Member',true)",[member.id]);
  const save=(resource,id,body)=>mutateRecord(pool,'smoke-company',admin.id,resource,id,body);
  const project=await save('projects',null,{name:'Report project'});
  const task=await save('tasks',null,{title:'Site inspection with a long title for report wrapping',projectId:project.id,assigneeId:member.id,allDayDate:'2026-11-02',endDate:'2026-11-02'});
  await pool.query(`INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at)
    SELECT t.workspace_id,t.id,$2,'task.updated',to_jsonb(t),to_jsonb(t)||jsonb_build_object('status','Done'),('2026-11-01'::date + TIME '12:00') AT TIME ZONE 'Asia/Manila'
    FROM tm_task t CROSS JOIN generate_series(1,123) WHERE t.id=$1`,[task.id,member.id]);
  const context=await browser.newContext({extraHTTPHeaders:{'X-Company-ID':'smoke-company'}}),memberContext=await browser.newContext({extraHTTPHeaders:{'X-Company-ID':'smoke-company'}});
  for(const [ctx,user] of [[context,admin],[memberContext,member]])assert.equal((await ctx.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email:user.email,password}})).status(),200);
  const page=await context.newPage(),errors=[],reads=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydrat/i.test(m.text()))errors.push(m.text());});page.on('request',r=>{if(new URL(r.url()).pathname==='/api/workspace/report')reads.push(new URL(r.url()));});
  for(const theme of ['light','dark'])for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:844});await page.addInitScript(theme=>localStorage.setItem('coliconstruct-theme',theme),theme);await page.goto(origin+'/reports?date=2026-11-01');
    const feed=page.getByRole('region',{name:'Daily activity',exact:true});await feed.locator('.activity-event').first().waitFor();assert.equal(await feed.locator('.activity-event').count(),50);assert.equal(await page.getByRole('button',{name:'Refresh report',exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Refresh data',exact:true}).count(),0);
    assert.equal(await feed.locator('.activity-summary > div').count(),3);assert.equal(await feed.locator('.activity-summary > div').filter({hasText:'Completed'}).locator('strong').innerText(),'1');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('button',{name:'Report user',exact:true}).click();let modal=page.getByRole('dialog',{name:'Changed by',exact:true});await modal.getByRole('textbox',{name:'Search users',exact:true}).fill('Seed Member');await modal.getByRole('button',{name:'Seed Member',exact:true}).click();await feed.locator('.activity-event').first().waitFor();assert.equal(new URL(page.url()).searchParams.get('user'),member.id);
    await page.getByRole('button',{name:'Report project',exact:true}).click();modal=page.getByRole('dialog',{name:'Filter report by project',exact:true});await modal.getByRole('button',{name:'Report project',exact:true}).click();await feed.locator('.activity-event').first().waitFor();await page.screenshot({path:`.artifacts/reports-activity-${theme}-${width}.png`,animations:'disabled'});
    await page.getByRole('tab',{name:'Activity',exact:true}).focus();await page.keyboard.press('ArrowRight');await page.getByRole('tab',{name:'Scheduled tasks',exact:true}).waitFor();assert.equal(await page.getByRole('tab',{name:'Scheduled tasks',exact:true}).evaluate(el=>el===document.activeElement),true);
    await page.getByRole('button',{name:'Next report day',exact:true}).click();await page.getByRole('region',{name:'Scheduled report table',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('date'),'2026-11-02');assert.equal(await page.getByRole('button',{name:'Refresh report',exact:true}).count(),1);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:`.artifacts/reports-scheduled-${theme}-${width}.png`,animations:'disabled'});
  }
  let downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download report PDF',exact:true}).click();let download=await downloadPromise;assert.equal(download.suggestedFilename(),'schedule-report-2026-11-02.pdf');await download.saveAs('.artifacts/reports-schedule.pdf');
  await page.getByRole('button',{name:'Previous report day',exact:true}).click();await page.getByRole('tab',{name:'Activity',exact:true}).click();const feed=page.getByRole('region',{name:'Daily activity',exact:true});await feed.locator('.activity-event').first().waitFor();
  await feed.getByRole('button',{name:'Load more activity',exact:true}).click();await feed.locator('.activity-event').nth(99).waitFor();await feed.getByRole('button',{name:'Load more activity',exact:true}).click();await feed.locator('.activity-event').nth(122).waitFor();assert.equal(await feed.getByRole('button',{name:'Load more activity',exact:true}).count(),0);
  await feed.getByRole('button',{name:'View task history',exact:true}).first().click();const history=page.getByRole('dialog',{name:'Task history',exact:true});await history.locator('.activity-event').first().waitFor();await history.getByRole('button',{name:'Close task history',exact:true}).click();
  const failExport=route=>new URL(route.request().url()).searchParams.get('limit')==='100' ? route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Export offline'})}) : route.continue();await page.route('**/api/workspace/report?*',failExport);await page.getByRole('button',{name:'Download report PDF',exact:true}).click();await page.getByRole('alert').filter({hasText:'Could not export the complete report. Please try again.'}).waitFor();await page.unroute('**/api/workspace/report?*',failExport);
  const before=reads.filter(u=>u.searchParams.get('limit')==='100').length;downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download report PDF',exact:true}).click();download=await downloadPromise;await download.saveAs('.artifacts/reports-activity.pdf');assert.equal(reads.filter(u=>u.searchParams.get('limit')==='100').length-before,2,'PDF fetches all 123 rows across both API pages');
  const failedRefresh=route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Report refresh failed'})});await page.route('**/api/workspace/report?*',failedRefresh,{times:1});await page.getByRole('button',{name:'Refresh report',exact:true}).click();await page.getByRole('alert').filter({hasText:'Report refresh failed'}).waitFor();assert.equal(await feed.locator('.activity-event').count(),123,'Failed refresh preserves loaded rows');await page.unroute('**/api/workspace/report?*',failedRefresh);await feed.getByRole('button',{name:'Retry activity',exact:true}).click();await feed.locator('.activity-event').first().waitFor();await feed.getByRole('alert').waitFor({state:'hidden'});
  const memberPage=await memberContext.newPage();await memberPage.goto(origin+'/reports?date=2026-11-01');await memberPage.getByRole('region',{name:'Daily activity',exact:true}).locator('.activity-event').first().waitFor();assert.equal(await memberPage.getByRole('button',{name:'Report user',exact:true}).count(),0);assert.equal((await memberContext.request.get(origin+'/api/workspace/report?date=2026-11-01&userId='+admin.id)).status(),403);
  await page.getByRole('button',{name:'Clear report filters',exact:true}).click();await page.getByRole('button',{name:'Previous report day',exact:true}).click();await page.getByRole('heading',{name:'No recorded activity',exact:true}).waitFor();assert.deepEqual(errors,[]);
  console.log('Report tabs, centered date navigation, searchable filters, member scope, compact paginated table, history, one refresh with cached failure recovery and complete activity/schedule PDF exports passed at desktop/390/320 in both themes. Ephemeral database only.');
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}


