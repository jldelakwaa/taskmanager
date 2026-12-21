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
  const views=page=>page.getByRole("group",{name:"Task view",exact:true});
  const header=page=>page.locator("header:is(.workspace-topbar,.management-topbar):visible:has([data-header-user])");
  async function checkHeader(page,name) {
    await header(page).waitFor();
    assert.equal(await header(page).locator('[data-header-user]').innerText(),name);
    assert.equal(await header(page).locator('[data-header-user]').isVisible(),true);
    assert.equal(Math.round((await header(page).boundingBox()).height),48);
    assert.equal(await header(page).getByRole("button",{name:/Expand page header|Shrink page header/}).count(),0);
    const settings=header(page).getByRole("button",{name:"Settings menu",exact:true});
    await settings.click();await page.getByRole("menu").waitFor();
    assert.equal(await page.getByRole("menuitem",{name:"Account settings",exact:true}).isVisible(),true);
    assert.equal(await page.getByRole("menuitem",{name:"Sign out",exact:true}).isVisible(),true);
    await page.keyboard.press("Escape");await page.getByRole("menu").waitFor({state:"hidden"});
    await page.waitForFunction(node=>node===document.activeElement,await settings.elementHandle());
    assert.equal(await header(page).getByRole("button",{name:"Sign out",exact:true}).count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await adminPage.goto(`${origin}/tasks`);
  await adminPage.getByRole("region",{name:"Task calendar",exact:true}).waitFor();
  assert.deepEqual(await views(adminPage).getByRole("button").allTextContents(),["Table","Daily","Calendar"]);
  assert.equal(await views(adminPage).getByRole("button",{name:"Calendar",exact:true}).getAttribute("aria-pressed"),"true");
  assert.equal(await adminPage.getByRole("button",{name:/^Filters/}).count(),0);
  assert.equal(await adminPage.getByRole("button",{name:"Add task",exact:true}).count(),0);
  assert.equal(await adminPage.locator('[aria-label="Task deadlines"],.page-heading').count(),0);
  await views(adminPage).getByRole("button",{name:"Table",exact:true}).click();
  const toolbar=adminPage.getByRole("toolbar",{name:"Task table actions",exact:true});
  await toolbar.getByRole("button",{name:"Add task",exact:true}).click();
  const task=adminPage.getByRole("dialog",{name:"Create a task",exact:true});await task.getByLabel("Task name",{exact:true}).fill("Header navigation work");
  await task.getByRole("button",{name:"Task color",exact:true}).click();
  await adminPage.getByRole("textbox",{name:"Hex color",exact:true}).fill("#19a7ce");
  await adminPage.keyboard.press("Escape");
  assert.match(await task.getByRole("button",{name:"Task color",exact:true}).innerText(),/#19a7ce/);
  await task.getByRole("button",{name:"Create task",exact:true}).click();await task.waitFor({state:"hidden"});
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_task WHERE title='Header navigation work'")).rows[0].n,1);
  assert.equal((await pool.query("SELECT color FROM tm_task WHERE title='Header navigation work'")).rows[0].color,"#19a7ce");
  await adminPage.getByRole("button",{name:/^Filters/}).click();
  await adminPage.getByRole("combobox",{name:"Filter by status",exact:true}).selectOption("Done");
  await adminPage.getByText("No matching tasks",{exact:true}).waitFor();
  for (const name of ["Table"]) {
    const choice = views(adminPage).getByRole("button", {name, exact:true});
    await choice.click();
    assert.equal(await choice.getAttribute("aria-pressed"), "true");
    assert.equal(await adminPage.getByRole("combobox",{name:"Filter by status",exact:true}).inputValue(),"Done");
  }
  await views(adminPage).getByRole("button",{name:"Calendar",exact:true}).click();
  assert.equal(await adminPage.getByRole("button",{name:/^Filters/}).count(),0);
  await adminPage.getByRole("region",{name:"Calendar tasks",exact:true}).getByRole("button",{name:"Header navigation work",exact:true}).waitFor();
  await views(adminPage).getByRole("button",{name:"Daily",exact:true}).click();
  assert.equal(await adminPage.getByRole("button",{name:/^Filters/}).count(),0);
  await views(adminPage).getByRole("button",{name:"Table",exact:true}).click();
  if(await adminPage.getByRole("button",{name:/^Filters/}).getAttribute("aria-expanded")!=="true") await adminPage.getByRole("button",{name:/^Filters/}).click();
  assert.equal(await adminPage.getByRole("combobox",{name:"Filter by status",exact:true}).inputValue(),"all");
  for(const theme of ["light","dark"]) {
    await adminPage.evaluate(value=>{localStorage.setItem("coliconstruct-theme",value);window.dispatchEvent(new StorageEvent("storage",{key:"coliconstruct-theme",newValue:value}));},theme);
    for(const width of [1280,390,320]) {
      await adminPage.setViewportSize({width,height:844});
      for(const path of ["/tasks","/admin","/admin/projects","/admin/clients","/admin/availability","/admin/users","/reports","/admin/settings","/account","/companies?switch=1"]) {
        console.log("Header check",theme,width,path); await adminPage.goto(origin+path);await checkHeader(adminPage,admin.name);
        assert.equal(await adminPage.locator('.sidebar-nav').getByRole('button',{name:'Settings',exact:true}).count(),0);
        if(path==="/tasks") {
          const initialSwitch=await views(adminPage).boundingBox();
          await views(adminPage).getByRole("button",{name:"Table",exact:true}).click();
          const tableSwitch=await views(adminPage).boundingBox();
          assert.ok(Math.abs(initialSwitch.x-tableSwitch.x)<1&&Math.abs(initialSwitch.y-tableSwitch.y)<1&&Math.abs(initialSwitch.width-tableSwitch.width)<1,JSON.stringify({initialSwitch,tableSwitch}));
          const search=toolbar.getByRole("textbox",{name:"Search tasks",exact:true}),add=toolbar.getByRole("button",{name:"Add task",exact:true});
          const filterBox=await toolbar.getByRole("button",{name:/^Filters/}).boundingBox(),addBox=await add.boundingBox();
          assert.ok(filterBox.x<addBox.x&&Math.abs(filterBox.y-addBox.y)<2,JSON.stringify({filterBox,addBox}));
          assert.ok((await search.boundingBox()).x<(await add.boundingBox()).x);
          await toolbar.getByRole("button",{name:"Refresh data",exact:true}).click();
          await adminPage.getByRole("button",{name:"Edit Header navigation work",exact:true}).click();
          const details=adminPage.getByRole("dialog",{name:"Task details",exact:true});assert.match(await details.getByRole("button",{name:"Task color",exact:true}).innerText(),/#19a7ce/);
          await details.getByRole("button",{name:"Task color",exact:true}).click();await adminPage.screenshot({path:`.artifacts/task-color-${theme}-${width}.png`,animations:"disabled"});await adminPage.keyboard.press("Escape");await details.getByRole("button",{name:"Close task editor",exact:true}).click();
          await adminPage.screenshot({path:`.artifacts/task-toolbar-${theme}-${width}.png`,animations:"disabled"});
          await views(adminPage).getByRole("button",{name:"Daily",exact:true}).click();
          const dailySwitch=await views(adminPage).boundingBox();assert.ok(Math.abs(initialSwitch.x-dailySwitch.x)<1&&Math.abs(initialSwitch.y-dailySwitch.y)<1);
          assert.equal(await adminPage.getByRole("button",{name:/^Filters/}).count(),0);
          await views(adminPage).getByRole("button",{name:"Calendar",exact:true}).click();
          const calendarSwitch=await views(adminPage).boundingBox();assert.ok(Math.abs(initialSwitch.x-calendarSwitch.x)<1&&Math.abs(initialSwitch.y-calendarSwitch.y)<1);
          if(width<640) await adminPage.getByRole("button",{name:"Month",exact:true}).click();
          await adminPage.getByLabel("Calendar month",{exact:true}).fill("2026-08");
          assert.equal(await adminPage.getByRole("group",{name:/^Calendar day /}).count(),42);
          assert.equal(await adminPage.getByRole("group",{name:/^Calendar day /}).evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().bottom<=innerHeight+1)),true);
          await adminPage.screenshot({path:`.artifacts/calendar-toolbar-${theme}-${width}.png`,animations:"disabled"});
        }
        await header(adminPage).getByRole("button",{name:"Settings menu",exact:true}).click();
        const management=path==="/account"||path.startsWith("/companies");
        assert.equal(await adminPage.getByRole("menuitem",{name:"Workspace settings",exact:true}).count(),management?0:1);
        await adminPage.getByRole("menuitem",{name:"Account settings",exact:true}).click();await adminPage.waitForURL("**/account");
        const navigation=adminPage.getByRole('navigation',{name:'Management pages',exact:true});
        if(width<1024)await adminPage.getByRole('button',{name:'Open navigation',exact:true}).click();
        assert.equal(await navigation.getByRole('link',{name:'Account settings',exact:true}).isVisible(),true);
        if(width<1024)await adminPage.keyboard.press('Escape');
      }
    }
  }
  console.log("All page headers, visible names, settings menu, account/sidebar links, task default/order, Table filter persistence and full calendar fit passed in both themes at desktop/390/320.");
  await adminPage.setViewportSize({width:1280,height:900});await adminPage.goto(`${origin}/tasks`);
  await views(adminPage).getByRole('button',{name:'Table',exact:true}).click();
  await views(adminPage).getByRole('button',{name:'Calendar',exact:true}).click();
  await adminPage.keyboard.press('Control+k');
  await adminPage.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Search tasks');
  assert.equal(await views(adminPage).getByRole('button',{name:'Table',exact:true}).getAttribute('aria-pressed'),'true');
  await header(adminPage).getByRole('button',{name:'Settings menu',exact:true}).click();await adminPage.getByRole('menuitem',{name:'Workspace settings',exact:true}).click();await adminPage.waitForURL('**/admin/settings');
  await adminPage.locator('.sidebar-nav').getByRole('button',{name:'Tasks',exact:true}).click();await adminPage.waitForURL('**/tasks');
  assert.equal(await views(adminPage).getByRole('button',{name:'Calendar',exact:true}).getAttribute('aria-pressed'),'true');
  await login(memberPage,member.email);await memberPage.goto(`${origin}/tasks`);await header(memberPage).waitFor();
  await header(memberPage).getByRole('button',{name:'Settings menu',exact:true}).click();assert.equal(await memberPage.getByRole('menuitem',{name:'Workspace settings',exact:true}).count(),0);await memberPage.keyboard.press('Escape');
  await views(memberPage).getByRole('button',{name:'Table',exact:true}).click();await memberPage.getByRole('button',{name:'Add task',exact:true}).click();const own=memberPage.getByRole('dialog',{name:'Create a task',exact:true});assert.equal(await own.getByRole('button',{name:'Assignee',exact:true}).count(),0);await own.getByRole('button',{name:'Close task editor',exact:true}).click();
  await pool.query('INSERT INTO tm_platform_admin(user_id) VALUES ($1)',[admin.id]);await adminPage.goto(`${origin}/platform`);await checkHeader(adminPage,admin.name);
  await header(adminPage).getByRole('button',{name:'Settings menu',exact:true}).click();await adminPage.getByRole('menuitem',{name:'Company administration',exact:true}).waitFor();await adminPage.keyboard.press('Escape');
  let release;const held=new Promise(resolve=>release=resolve);await memberPage.route('**/api/auth/sign-out',async route=>{await held;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Retry sign out'})});});
  await header(memberPage).getByRole('button',{name:'Settings menu',exact:true}).click();await memberPage.getByRole('menuitem',{name:'Sign out',exact:true}).click();
  await memberPage.getByRole('menuitem',{name:'Signing out…',exact:true}).waitFor();assert.equal(await memberPage.getByRole('menuitem',{name:'Signing out…',exact:true}).isDisabled(),true);
  release();await memberPage.getByRole('alert').filter({hasText:'Unable to sign out'}).waitFor();await memberPage.unroute('**/api/auth/sign-out');await memberPage.getByRole('menuitem',{name:'Sign out',exact:true}).click();await memberPage.waitForURL('**/sign-in');
  assert.deepEqual(errors,[]);console.log('Admin-only settings navigation, member creation, platform header, failed/pending sign out and successful retry passed. Isolated database only.');
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
