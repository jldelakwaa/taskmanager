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
const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 10 });
let child, browser, pool;
const label = process.argv[2] || "current";
if (!/^[a-z0-9_-]+$/i.test(label)) throw new Error("Use a simple output label without paths.");
const development = process.argv.includes("--dev");
const quick = process.argv.includes("--quick");
const measurements = [];
const sqlEvents = [];
const serverLogs = [];
const browserLogs = [];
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


  await pool.query("INSERT INTO tm_membership(workspace_id,user_id,role,active) VALUES ('smoke-company',$1,'Member',true)", [member.id]);
  const platform = (await auth.api.signUpEmail({ body: { name: "Platform", email: "platform@example.test", password } })).user;
  await pool.query("INSERT INTO tm_platform_admin(user_id) VALUES ($1)", [platform.id]);
  const setupUser = (await auth.api.signUpEmail({ body: { name: "Setup", email: "setup@example.test", password } })).user;
  await pool.query(`INSERT INTO tm_password_setup(user_id,initial_password_hash) SELECT "userId",password FROM "account" WHERE "userId"=$1 AND "providerId"='credential'`,[setupUser.id]);
  const projectId = randomBytes(16).toString("hex");
  await pool.query("INSERT INTO tm_project(id,workspace_id,name) VALUES ($1,'smoke-company','Load audit project')", [projectId]);
  await pool.query(`INSERT INTO tm_task(id,workspace_id,project_id,assignee_id,title,description,created_by,all_day_date)
    SELECT gen_random_uuid(),'smoke-company',$1,$2,'Task '||n,repeat('Task context. ',20),$3,current_date FROM generate_series(1,120) n`,[projectId,member.id,admin.id]);
  mkdirSync('.artifacts', { recursive: true });
  child = spawn(process.execPath, [...(development ? [] : ['--import', './scripts/profile-sql.mjs']), 'node_modules/next/dist/bin/next', development ? 'dev' : 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: process.cwd(), env: { ...process.env, NODE_ENV: development ? 'development' : 'production' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let lines = '';
  child.stdout.on('data', data => { lines += data; const parts=lines.split('\n'); lines=parts.pop(); for(const line of parts) { if(line.startsWith('PAGE_LOAD_SQL ')) sqlEvents.push(JSON.parse(line.slice(14))); else if(development) serverLogs.push(line+'\n'); } });
  child.stderr.on('data', data => { if(development) serverLogs.push(String(data)); });
  for(let i=0;;i++) { try {if((await fetch(origin+'/api/auth/get-session')).ok)break;}catch{} if(i>100)throw new Error('App did not start. Build first.'); await new Promise(resolve=>setTimeout(resolve,100)); }
  browser = await chromium.launch({channel:'msedge', headless:true});
  async function profile(page, role, path, navigate) {
    const requests=[]; const sizes=[]; const sqlStart=sqlEvents.length;
    const onRequest=request=>{const url=new URL(request.url());if(url.origin===origin && (url.pathname.startsWith('/api/') || request.headers().rsc)) requests.push(url.pathname+url.search.replace(/_rsc=[^&]+/g,'_rsc'));};
    const onResponse=async response=>{if(response.request().resourceType()==='script') sizes.push((await response.body().catch(()=>Buffer.alloc(0))).length);};
    page.on('request',onRequest); page.on('response',onResponse);
    const start=performance.now(); await (navigate ? navigate() : page.goto(origin+path, {waitUntil:'domcontentloaded'}));
    if(navigate) await page.waitForURL(origin+path);
    await page.waitForLoadState('networkidle');
    await page.locator('.content-loading:visible').first().waitFor({state:'hidden'});
    const settledMs=Math.round(performance.now()-start);
    const timings=await page.evaluate(()=>{const n=performance.getEntriesByType('navigation')[0];return {ttfbMs:Math.round(n.responseStart-n.requestStart),domMs:Math.round(n.domContentLoadedEventEnd),htmlKB:Math.round(n.decodedBodySize/1024)};});
    const sql=sqlEvents.slice(sqlStart); const counts={};for(const event of sql)counts[event.category]=(counts[event.category]||0)+1;
    const row={role,path,kind:navigate?'navigation':'reload',finalPath:new URL(page.url()).pathname,settledMs,...(!navigate?timings:{}),sqlQueries:development ? null : sql.length,sql:counts,requests,scriptKB:Math.round(sizes.reduce((a,b)=>a+b,0)/1024)};
    if(role === 'platform' && path === '/platform') assert.equal(requests.some(url => url.startsWith('/api/companies/platform')), false, 'The initial platform list must reuse server data');
    measurements.push(row); console.log(JSON.stringify(row));
    page.off('request',onRequest);page.off('response',onResponse);
  }
  const contexts=[];
  for(const [role,user,paths] of [
    ['public',null,['/','/sign-in','/sign-up','/forgot-password','/reset-password','/verify-email','/invite','/preview']],
    ['admin',admin,['/admin','/admin/projects','/admin/users','/admin/settings','/tasks','/calendar','/reports','/settings','/team','/dashboard','/admin/accounts','/account','/companies?switch=1','/enter','/set-password','/join-company?company=smoke-company']],
    ['member',member,['/tasks','/reports','/account','/companies?switch=1']],
    ['platform',platform,['/platform','/platform/companies/smoke-company','/account']],
    ['setup',setupUser,['/set-password']],
  ]) {
    const context=await browser.newContext(); contexts.push(context); const page=await context.newPage();
    if(development) { page.on('pageerror', error => browserLogs.push(error.message+'\n')); page.on('console', msg => {browserLogs.push(msg.type()+': '+msg.text()+'\n');}); }
    if(user){const login=await context.request.post(origin+'/api/auth/sign-in/email',{data:{email:user.email,password}});assert.equal(login.status(),200);}
    for(const path of paths.filter(path => !quick || ["/","/sign-in","/admin","/admin/users","/tasks","/reports","/account","/platform"].includes(path))) await profile(page,role,path);
    if(role==='admin' && !quick){
      await page.goto(origin+'/admin');await page.waitForLoadState('networkidle');
      for(const [title,path] of [['Projects','/admin/projects'],['Team','/admin/users'],['Settings','/admin/settings'],['Tasks','/tasks'],['Reports','/reports']]) await profile(page,role,path,()=>page.locator('.sidebar-nav').getByRole('button',{name:title,exact:true}).click());
      sqlEvents.length=0;
      const requests=[];const handler=r=>{if(new URL(r.url()).pathname.startsWith('/api/'))requests.push(new URL(r.url()).pathname);};page.on('request',handler);
      await page.evaluate(()=>{for(let i=0;i<5;i++)window.dispatchEvent(new Event('focus'));});await page.waitForLoadState('networkidle');await new Promise(resolve=>setTimeout(resolve,250));
      page.off('request',handler);const row={role,kind:'focus-burst',requests,sqlQueries:sqlEvents.length};measurements.push(row);console.log(JSON.stringify(row));
    }
  }
  writeFileSync(`.artifacts/page-loads-${label}.json`,JSON.stringify({mode: development ? 'development' : 'production',fixture:'isolated PGlite, 120 tasks; settled includes the browser network-idle wait; SQL counts include automatic prefetch',measurements},null,2));
} finally {
  if(browser)await browser.close();
  if(child && child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  if(pool)await pool.end();await socket.stop();await db.close();
  if(development){writeFileSync(`.artifacts/page-loads-${label}-server.log`,serverLogs.join("")); writeFileSync(`.artifacts/page-loads-${label}-browser.log`,browserLogs.join(""));}
}
