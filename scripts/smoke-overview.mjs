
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
  await pool.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES('smoke-company',$1,'Member',true) ON CONFLICT(workspace_id,user_id) DO UPDATE SET active=true,role='Member'",[member.id]);
  const save=(resource,id,body)=>mutateRecord(pool,'smoke-company',admin.id,resource,id,body);
  const today=(await pool.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date::text AS day")).rows[0].day,month=today.slice(0,7);
  const project=await save('projects',null,{name:'Active site project',status:'In progress',targetDate:'2001-01-01'});
  await save('projects',null,{name:'Finished project',status:'Completed'});
  await save('projects',null,{name:'Hidden project',archived:true});
  const old=await save('tasks',null,{title:'Historic completed work',projectId:project.id,allDayDate:'2000-01-01',endDate:'2000-01-02',status:'Done'});
  const overdue=await save('tasks',null,{title:'Overdue site coordination',projectId:project.id,allDayDate:'2001-01-01',endDate:'2001-01-02'});
  await save('tasks',null,{title:'Today’s long task name to verify readable wrapping and status placement on narrow screens',projectId:project.id,allDayDate:today,endDate:today,assigneeId:member.id});
  await save('tasks',null,{title:'Far future work',projectId:project.id,allDayDate:'2099-01-01',endDate:'2099-01-02'});
  const adminContext=await browser.newContext({extraHTTPHeaders:{'X-Company-ID':'smoke-company'}}),memberContext=await browser.newContext({extraHTTPHeaders:{'X-Company-ID':'smoke-company'}});
  const errors=[],projectReads=[];
  for(const [context,user] of [[adminContext,admin],[memberContext,member]]){
    const login=await context.request.post(origin+'/api/auth/sign-in/email',{headers:{Origin:origin},data:{email:user.email,password}});assert.equal(login.status(),200);
  }
  const page=await adminContext.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/hydrat/i.test(m.text()))errors.push(m.text());});page.on('request',r=>{if(new URL(r.url()).pathname==='/api/workspace/tasks'&&new URL(r.url()).searchParams.has('project'))projectReads.push(r.url());});
  const active=()=>page.locator('.stat-card').filter({hasText:'Active projects'});
  for(const theme of ['light','dark'])for(const width of [1280,390,320]){
    await page.setViewportSize({width,height:844});await page.addInitScript(theme=>localStorage.setItem('coliconstruct-theme',theme),theme);await page.goto(origin+'/admin');
    await page.getByRole('region',{name:'Project progress table',exact:true}).waitFor();assert.equal(await active().locator('strong').innerText(),'01');
    assert.equal(await page.getByRole('heading',{name:'Manage your team',exact:true}).count(),0);
    const work=page.getByRole('region',{name:'Monthly workload',exact:true});await work.getByRole('button',{name:/Overdue site coordination/}).waitFor();assert.equal(await work.getByRole('button',{name:/Historic completed work|Far future work/}).count(),0);
    const row=page.getByRole('region',{name:'Project progress table',exact:true}).getByRole('row').filter({hasText:'Active site project'});assert.ok((await row.innerText()).includes('1/4'));assert.equal(await row.locator('td').last().innerText(),'1');assert.equal(await page.getByRole('link',{name:'Hidden project',exact:true}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await work.getByRole('button',{name:/Overdue site coordination/}).click();let modal=page.getByRole('dialog',{name:'Task details',exact:true});await modal.waitFor();assert.equal(new URL(page.url()).pathname,'/admin');await modal.getByRole('button',{name:'Close task editor',exact:true}).click();assert.equal(await page.getByText(/^Unsaved draft:/).count(),0);
    await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`.artifacts/overview-${theme}-${width}.png`,fullPage:true,animations:'disabled'});
  }
  assert.equal(projectReads.length,0,'Overview does not download full project histories');
  await page.getByRole('button',{name:'Previous overview month',exact:true}).click();await page.getByText('No upcoming tasks in this workload.',{exact:true}).waitFor();assert.equal(await active().locator('strong').innerText(),'01');
  assert.ok((await page.getByRole('region',{name:'Project progress table',exact:true}).getByRole('row').filter({hasText:'Active site project'}).innerText()).includes('1/4'));
  await page.getByRole('link',{name:'Active site project',exact:true}).click();await page.getByRole('region',{name:'Tasks for Active site project',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('project'),project.id);await page.getByRole('button',{name:'Edit Historic completed work',exact:true}).waitFor();assert.equal(projectReads.length,1);
  await page.goto(origin+'/admin');await page.getByRole('link',{name:'View completed',exact:true}).click();await page.waitForURL(url=>url.pathname==='/tasks'&&url.searchParams.get('status')==='Done');
  let current=await save('tasks',overdue.id,{version:overdue.version,status:'Done'});await page.goto(origin+'/admin');const row=page.getByRole('region',{name:'Project progress table',exact:true}).getByRole('row').filter({hasText:'Active site project'});await page.getByText('No overdue tasks in this workload.',{exact:true}).waitFor();assert.equal(await row.locator('td').last().innerText(),'0');assert.ok((await row.innerText()).includes('2/4'));
  await save('tasks',current.id,{version:current.version,status:'To do'});assert.ok(old.id&&month);
  const memberPage=await memberContext.newPage();await memberPage.goto(origin+'/admin');assert.equal(await memberPage.getByRole('region',{name:'Project progress table',exact:true}).count(),0);
  assert.deepEqual(errors,[]);console.log('Overview scopes company/month metrics, excludes completed/archived active projects, opens tasks without drafts, shows full-history project progress and handles empty months. Desktop/390/320, light/dark, lazy project reads and member authorization passed. Ephemeral database only.');
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
