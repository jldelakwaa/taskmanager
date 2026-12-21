import { pickTaskDates } from "./pick-task-dates.mjs";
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

// Isolated browser-to-database test: no .env, real accounts, email or hosted writes.
const db = await PGlite.create();
const socket = new PGLiteSocketServer({
  db,
  host: "127.0.0.1",
  port: 0,
  maxConnections: 10,
});
let child, browser, pool;
try {
  mkdirSync(".artifacts", { recursive: true });
  await socket.start();
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    DATABASE_URL: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`,
    DATABASE_POOL_MAX: "1",
    DATABASE_SSL_CA: "",
    DATABASE_SSL_CA_FILE: "",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: origin,
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    RESEND_API_KEY: "",
    AUTH_EMAIL_FROM: "",
    WORKSPACE_ID: "obsolete-default",
    COMPANY_ADMIN_DEFAULT_PASSWORD: randomBytes(24).toString("hex"),
  });
  const { betterAuth } = await import("better-auth");
  const { getMigrations } = await import("better-auth/db/migration");
  const { authOptions, pool: authPool } = await import(
    "../lib/auth-options.mjs"
  );
  pool = authPool;
  await (await getMigrations(authOptions)).runMigrations();
  await migrateWorkspace(pool, true);
  const auth = betterAuth({
    ...authOptions,
    emailAndPassword: { ...authOptions.emailAndPassword, autoSignIn: false },
    logger: { disabled: true },
  });
  const password = randomBytes(24).toString("hex");
  const users = {};
  for (const name of ["Alice", "Bob", "Worker", "Unverified", "Platform"]) {
    users[name] = (
      await auth.api.signUpEmail({
        body: { name, email: `${name.toLowerCase()}@example.test`, password },
      })
    ).user;
  }
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id<>$1', [
    users.Unverified.id,
  ]);
  await pool.query("INSERT INTO tm_platform_admin(user_id) VALUES ($1)",[users.Platform.id]);
  await pool.query('UPDATE "user" SET "emailVerified"=false WHERE id=$1',[users.Platform.id]);
  child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  child.stdout.resume();
  child.stderr.resume();
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(`${origin}/api/auth/get-session`)).ok) break;
    } catch {}
    if (attempt > 150 || child.exitCode !== null)
      throw new Error("Isolated app did not start. Build first.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHANNEL === "chromium"
      ? {}
      : { channel: "msedge" }),
    headless: true,
  });
  const contexts = await Promise.all(
    Array.from({ length: 4 }, () => browser.newContext()),
  );
  const [alice, bob, worker, unverified] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  const runtimeErrors = [];
  for (const page of [alice, bob, worker, unverified])
    page.on("pageerror", (error) => runtimeErrors.push(error.message));
  async function login(page, name, suppliedPassword=password) {
    await page.goto(`${origin}/sign-in`);
    await page.locator('input[name="email"]').fill(users[name].email);
    await page.locator('input[name="password"]').fill(suppliedPassword);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(url => ["/companies", "/admin", "/tasks", "/platform", "/set-password"].includes(url.pathname));
  }
  async function changeTheme(page, value) {
    await page.waitForLoadState("networkidle");
    const settings=await page.context().newPage();
    await settings.goto(`${origin}/account`);
    await settings.getByRole("button",{name:value==="dark"?/^Dark/:/^Light/}).click();
    await page.waitForFunction(value=>document.documentElement.dataset.theme===value,value);
    await settings.close();
  }
  async function ready(page) {
    if (new URL(page.url()).pathname === "/tasks") {
      const table = page.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true });
      await table.click();
    }
    await page
      .getByRole("button", { name: "Refresh data", exact: true })
      .waitFor();
    await page
      .getByText("Refreshing…", { exact: true })
      .waitFor({ state: "hidden" });
  }
  const platformContext=await browser.newContext({extraHTTPHeaders:{"x-forwarded-for":"198.51.100.20"}});
  const platform=await platformContext.newPage();
  platform.on("pageerror",error=>runtimeErrors.push(error.message));
  async function provision(name,email) {
    await platform.goto(`${origin}/platform`);
    await platform.getByRole("button",{name:"Create company",exact:true}).click();
    const dialog=platform.getByRole("dialog",{name:"Create company",exact:true});
    await dialog.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    const height=await dialog.evaluate(el=>el.getBoundingClientRect().height);
    await dialog.getByRole("button",{name:"Create company",exact:true}).click();
    assert.equal(await dialog.locator('input[name="name"]').evaluate(el=>el===document.activeElement && el.validity.valueMissing),true);
    assert.equal(await dialog.evaluate(el=>el.getBoundingClientRect().height),height);
    assert.equal(await dialog.locator('input[type="password"]').count(),0);
    await dialog.locator('input[name="name"]').fill(name);
    await dialog.locator('input[name="email"]').fill(email);
    await dialog.getByRole("button",{name:"Create company",exact:true}).click();
    await dialog.waitFor({state:"hidden"});
    await platform.getByRole("link",{name,exact:true}).waitFor();
    const company=(await pool.query("SELECT id,slug FROM tm_workspace WHERE name=$1",[name])).rows[0];
    assert.equal((await pool.query("SELECT 1 FROM tm_membership WHERE workspace_id=$1 AND user_id=$2",[company.id,users.Platform.id])).rowCount,0);
    return company;
  }
  async function create(page, name, slug) {
    const owner=page===alice?users.Alice:users.Bob;
    const company=await provision(name,owner.email);
    assert.equal(company.slug,slug);
    await page.goto(`${origin}/companies`);
    await page.getByRole("button",{name:"Open "+name,exact:true}).click();
    await page.waitForURL("**/admin");await ready(page);
    return company.id;
  }
  async function projectTask(page, title) {
    await page.goto(`${origin}/admin/projects`);
    await ready(page);
    await page
      .getByRole("button", { name: "Project", exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    await dialog.locator('input[name="name"]').fill(`${title} project`);
    await dialog
      .getByRole("button", { name: "Save project", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await page.goto(`${origin}/tasks`);
    await ready(page);
    await page.getByRole("button", { name: "Add task", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.locator('input[name="title"]').fill(title);
    await dialog.getByLabel("Project", { exact: true }).click();
    const projectPicker = page.getByRole("dialog", { name: "Choose a project", exact: true });
    await projectPicker.getByRole("textbox", { name: "Search projects" }).fill(`${title} project`);
    await projectPicker.getByRole("button", { name: `${title} project`, exact: true }).click();
    await pickTaskDates(dialog, "");
    if (title === "Alpha private task") {
      await dialog.getByRole("button", { name: "Assignee", exact: true }).click();
      const assigneePicker = page.getByRole("dialog", { name: "Choose an assignee", exact: true });
      await assigneePicker.getByRole("textbox", { name: "Search members", exact: true }).fill("Worker");
      await assigneePicker.getByRole("button", { name: "Worker", exact: true }).click();
    }
    await dialog
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
  }
  await login(alice, "Alice");
  await login(bob, "Bob");
  await login(worker, "Worker");
  await login(unverified, "Unverified");
  await unverified.goto(`${origin}/companies`);
  await unverified.getByRole("heading",{name:"Choose company",exact:true}).waitFor();
  assert.equal(await unverified.getByRole("button",{name:"Create company",exact:true}).count(),0);
  await login(platform,"Platform");
  const modalWrites = [];
  const trackModalWrites = request => {
    if (/^\/api\/(companies|workspace)/.test(new URL(request.url()).pathname) && !["GET", "HEAD"].includes(request.method())) modalWrites.push(request.url());
  };
  platform.on("request", trackModalWrites);
  for (const theme of ["light", "dark"]) {
    await changeTheme(platform, theme);
    for (const width of [1280, 390]) {
      await platform.setViewportSize({ width, height: 844 });
      await platform.getByRole("button", { name: "Create company", exact: true }).click();
      const modal = platform.getByRole("dialog", { name: "Create company", exact: true });
      await modal.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
      assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.equal(await modal.getByRole("textbox", { name: "Company name", exact: true }).evaluate(el => el === document.activeElement), true);
      await modal.getByRole("textbox", { name: "Company name", exact: true }).fill("Unsaved company draft");
      await modal.getByRole("textbox", { name: "Company email", exact: true }).fill("unsaved@example.test");
      const button = await modal.getByRole("button", { name: "Create company", exact: true }).boundingBox();
      assert.ok(button.height >= 36 && button.height <= 40 && button.width < 180);
      await platform.screenshot({ animations: "disabled", path: `.artifacts/company-modal-${theme}-${width}.png`, fullPage: true });
      await platform.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      await platform.waitForFunction(() => document.activeElement?.getAttribute("aria-label")==="Create company");
    }
  }
  for (const theme of ["light", "dark"]) {
    await changeTheme(platform, theme);
    for (const width of [1280, 390]) {
      await platform.setViewportSize({ width, height: 844 });
      for (const path of ["/platform", "/account"]) {
        await platform.goto(`${origin}${path}`, { waitUntil: "networkidle" });
        assert.ok(await platform.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} ${theme} ${width} fits`);
        if (path === "/account") {
          const passwordField = platform.locator('input[name="newPassword"]');
          if (await passwordField.count()) {
            await platform.getByRole("button", { name: "Show new password", exact: true }).click();
            assert.equal(await passwordField.getAttribute("type"), "text");
            assert.equal(await platform.locator('input[name="confirmPassword"]').getAttribute("type"), "password");
            assert.equal(await passwordField.evaluate(el => el.offsetHeight), 40);
          }
        }
        await platform.screenshot({ path: `.artifacts/ui-management-${path.slice(1)}-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
        if (width === 390) {
          const trigger = platform.getByRole("button", { name: "Open navigation", exact: true });
          await trigger.click();
          const drawer = platform.getByRole("dialog", { name: "Account navigation", exact: true });
          await drawer.waitFor();
          await drawer.getByRole("button", { name: "Close navigation", exact: true }).focus();
          await platform.keyboard.press("Shift+Tab");
          assert.ok(await drawer.evaluate(el => el.contains(document.activeElement)));
          await platform.keyboard.press("Escape");
          await drawer.waitFor({ state: "hidden" });
          assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
        }
      }
    }
  }
  await platform.goto(`${origin}/platform`);
  platform.off("request", trackModalWrites);
  assert.deepEqual(modalWrites, [], "Company modal audit must not create records");
  await changeTheme(platform, "light");
  await platform.setViewportSize({ width: 1280, height: 900 });
  console.log("Shared company modal fits desktop/mobile and both themes, focuses labelled fields, restores focus and sends no business writes: passed");

  assert.equal(
    (
      await unverified.request.post(`${origin}/api/companies`, {
        headers: { Origin: origin },
        data: { name: "Forged", slug: "forged-company", email:"unverified@example.test" },
      })
    ).status(),
    403,
  );
  const alphaId = await create(alice, "Alpha Company", "alpha-company");
  const betaId = await create(bob, "Beta Company", "beta-company");
  assert.notEqual(alphaId, betaId);
  const signupContext=await browser.newContext({viewport:{width:390,height:844}});
  const signup=await signupContext.newPage();
  signup.on("pageerror",error=>runtimeErrors.push(error.message));
  async function invalidCodePopup(page, field, button, container) {
    await container.evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    });
    const height=await container.evaluate(el=>el.getBoundingClientRect().height);
    for(const value of ["bad code","-invalid","invalid-","bad_code"]){
      await field.fill(value);await button.click();
      assert.equal(await field.evaluate(el=>el===document.activeElement&&el.validity.patternMismatch),true);
      assert.equal(await container.evaluate(el=>el.getBoundingClientRect().height),height);
    }
    await field.fill("valid-internal-hyphen");
    assert.equal(await field.evaluate(el=>el.checkValidity()),true);
  }
  await signup.goto(`${origin}/sign-up`);
  await invalidCodePopup(signup,signup.locator('input[name="companyCode"]'),signup.getByRole("button",{name:"Create account",exact:true}),signup.getByRole("region"));
  async function registerAtCompany(code, email, suppliedPassword=password) {
    await signup.goto(`${origin}/sign-up`);
    await signup.locator('input[name="companyCode"]:visible').fill(code);
    await signup.locator('input[name="name"]:visible').fill("Shared Identity");
    await signup.locator('input[name="email"]:visible').fill(email);
    await signup.locator('input[name="password"]:visible').fill(suppliedPassword);
    await signup.locator('input[name="confirmPassword"]:visible').fill(suppliedPassword);
    await signup.getByRole("button",{name:"Create account",exact:true}).click();
  }
  await signup.getByText(/Email verification is unavailable/).waitFor();
  assert.equal(await signup.getByRole("button",{name:"Continue with Google"}).count(),0);
  // An abandoned invitation must not override an explicit company registration.
  await signup.evaluate(() => sessionStorage.setItem("taskmanager-invite", "abandoned"));
  await registerAtCompany("alpha-company","Multi.Company@Example.test");
  await signup.waitForURL("**/join-company?company=alpha-company");
  await signup.getByRole("status").filter({hasText:"Access requested"}).waitFor();
  await signup.getByRole("link",{name:"Verify email",exact:true}).waitFor();
  assert.ok(await signup.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await signup.screenshot({ animations: "disabled",path:".artifacts/signup-company-pending-mobile.png",fullPage:true});
  const identity=(await pool.query('SELECT id FROM "user" WHERE lower(email)=$1',["multi.company@example.test"])).rows[0];
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_join_request WHERE user_id=$1",[identity.id])).rows[0].n,1);
  assert.equal((await alice.request.put(`${origin}/api/workspace/members/${identity.id}`,{headers:{Origin:origin,"X-Company-ID":alphaId},data:{role:"Member",active:true}})).status(),403);
  await signup.getByRole("button",{name:"Sign out",exact:true}).click();
  await registerAtCompany("beta-company","MULTI.COMPANY@example.test",randomBytes(24).toString("hex"));
  await signup.getByRole("alert").filter({hasText:"already exists"}).waitFor();
  await signup.getByRole("alert").getByRole("link",{name:"Sign in",exact:true}).click();
  await signup.waitForURL("**/sign-in?company=beta-company");
  await signup.getByRole("heading",{name:"Sign in",exact:true}).waitFor();
  assert.equal(await signup.locator('input[name="companyCode"]:visible').count(),0);
  await signup.getByText(/Password reset and email verification are currently unavailable/).waitFor();
  await signup.locator('input[name="email"]:visible').fill("multi.company@example.test");
  await signup.locator('input[name="password"]:visible').fill(password);
  await signup.getByRole("button",{name:"Sign In",exact:true}).click();
  await signup.waitForURL("**/join-company?company=beta-company");
  await signup.getByRole("status").filter({hasText:"Access requested"}).waitFor();
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM "user" WHERE lower(email)=$1',["multi.company@example.test"])).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_join_request WHERE user_id=$1",[identity.id])).rows[0].n,2);
  await signup.reload();
  await signup.getByRole("status").filter({hasText:"Access requested"}).waitFor();
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_join_request WHERE user_id=$1",[identity.id])).rows[0].n,2);
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[identity.id]);
  for(const [adminPage,companyId] of [[alice,alphaId],[bob,betaId]]) {
    const response=await adminPage.request.put(`${origin}/api/workspace/members/${identity.id}`,{headers:{Origin:origin,"X-Company-ID":companyId},data:{role:"Member",active:true}});
    assert.equal(response.status(),200);
  }
  await signup.goto(`${origin}/join-company?company=beta-company`);
  await signup.getByRole("button",{name:"Open company",exact:true}).click();
  await signup.waitForURL("**/tasks");await ready(signup);
  assert.equal(await signup.locator(".workspace-app").getAttribute("data-company-id"),betaId);
  await signup.goto(`${origin}/companies`);
  await signup.getByRole("button",{name:"Open Alpha Company",exact:true}).waitFor();
  await signup.getByRole("button",{name:"Open Beta Company",exact:true}).waitFor();
  assert.equal(await signup.getByRole("button",{name:/^Open (Alpha|Beta) Company$/}).count(),2);
  await signupContext.close();
  console.log("Company code at signup, pending verification, duplicate email reuse, two approvals and one shared identity: passed");

  await worker.goto(`${origin}/companies`);
  await worker
    .getByRole("button", { name: "Join company", exact: true })
    .click();
  await invalidCodePopup(worker,worker.locator('input[name="slug"]').last(),worker.getByRole("button",{name:"Request access",exact:true}),worker.getByRole("dialog"));
  await worker.locator('input[name="slug"]').last().fill("alpha-company");
  await worker
    .getByRole("button", { name: "Request access", exact: true })
    .click();
  await worker
    .getByRole("status")
    .getByText("Access requested.", { exact: false })
    .waitFor();
  await bob.goto(`${origin}/admin/accounts`);
  await ready(bob);
  await bob
    .getByRole("heading", { name: "No accounts awaiting access", exact: true })
    .waitFor();
  assert.ok(
    !(await bob.locator("body").innerText()).includes(users.Worker.email),
  );
  await alice.goto(`${origin}/admin/accounts`);
  await ready(alice);
  const card = alice
    .locator(".account-request-card")
    .filter({ hasText: users.Worker.email });
  await card
    .getByRole("button", { name: "Activate account", exact: true })
    .click();
  await alice
    .getByRole("heading", { name: "No accounts awaiting access", exact: true })
    .waitFor();
  await projectTask(alice, "Alpha private task");
  await projectTask(bob, "Beta private task");
  assert.ok(
    !(await bob.locator("body").innerText()).includes("Alpha private task"),
  );
  assert.equal(
    (
      await bob.request.get(`${origin}/api/workspace/snapshot`, {
        headers: { "X-Company-ID": alphaId },
      })
    ).status(),
    409,
  );
  console.log(
    "Verified company creation, company-specific access approval and private tasks: passed",
  );

  await worker.goto(`${origin}/companies`);
  await worker
    .getByRole("button", { name: "Open Alpha Company", exact: true })
    .click();
  await worker.waitForURL("**/tasks");
  await ready(worker);
  assert.equal(
    await worker.getByRole("button", { name: "Add task", exact: true }).count(),
    1,
  );
  assert.deepEqual(await worker.locator(".sidebar-nav button").allTextContents(), ["My tasks", "My reports"]);
  for (const path of ["/admin", "/admin/users", "/admin/settings", "/admin/projects", "/team"]) {
    console.log("Member direct link:",path); await worker.goto(origin + path); await worker.waitForURL("**/tasks");
  }
  assert.equal((await worker.request.post(origin + "/api/workspace/projects", {headers:{Origin:origin,"X-Company-ID":alphaId},data:{name:"Forbidden"}})).status(),403);
  await worker
    .getByRole("button", { name: "Alpha private task", exact: true })
    .click();
  let dialog = worker.getByRole("dialog");
  await dialog.locator('select[name="status"]').selectOption("Done");
  await bob.goto(`${origin}/admin/settings`);
  await ready(bob);
  await bob.locator('input[name="logoUrl"]').waitFor();
  const logoUrl = "https://logos.example.test/beta.png";
  await contexts[1].route(logoUrl, (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/png",
      body: readFileSync("public/brand/coliconstruct-logo.png"),
    }),
  );
  await bob.locator('input[name="logoUrl"]').fill(logoUrl);
  await bob.getByRole("button", { name: "Save settings", exact: true }).click();
  await bob
    .getByText("Workspace settings saved for the team.", { exact: true })
    .waitFor();
  await bob.locator(".workspace-sidebar").hover();
  await bob.locator(".custom-company-logo").waitFor();
  assert.equal(
    (
      await pool.query("SELECT logo_url FROM tm_workspace WHERE id=$1", [
        alphaId,
      ])
    ).rows[0].logo_url,
    null,
  );
  await bob.goto(`${origin}/admin/users`);
  await ready(bob);
  await bob.getByRole("tab", { name: "Invitations", exact: true }).click();
  await bob.getByRole("button",{name:"Create invitation",exact:true}).click();
  await bob.locator('input[name="email"]').fill("invalid-email");
  await bob.getByRole("button",{name:"Create invitation",exact:true}).click();
  assert.equal(await bob.locator('input[name="email"]').evaluate(el=>el===document.activeElement && el.validity.typeMismatch),true);
  await bob.locator('input[name="email"]').fill('cancelled@example.test');await bob.getByRole('dialog',{name:'Create invitation',exact:true}).getByRole('button',{name:'Close invitation',exact:true}).click();await bob.getByRole('button',{name:'Create invitation',exact:true}).click();assert.equal(await bob.locator('input[name="email"]').inputValue(),'cancelled@example.test');
  await bob.locator('input[name="email"]').fill(users.Worker.email);
  await bob.route('**/api/companies/invitations',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Temporary invitation failure'})}),{times:1});
  await bob.getByRole('dialog',{name:'Create invitation',exact:true}).getByRole('button',{name:'Create invitation',exact:true}).click();await bob.getByRole('dialog',{name:'Create invitation',exact:true}).getByRole('alert').waitFor();assert.equal(await bob.locator('input[name="email"]').inputValue(),users.Worker.email);
  let releaseInvitation;const invitationGate=new Promise(resolve=>releaseInvitation=resolve);let invitationPosts=0,failListRefresh=true;
  const invitationNetwork=async route=>{if(route.request().method()==='POST'){invitationPosts++;await invitationGate;return route.continue();}if(failListRefresh){failListRefresh=false;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'List refresh temporarily unavailable'})});}return route.continue();};await bob.route('**/api/companies/invitations',invitationNetwork);
  const startedInvitation=bob.waitForRequest(request=>request.method()==='POST'&&new URL(request.url()).pathname==='/api/companies/invitations');await bob.getByRole('dialog',{name:'Create invitation',exact:true}).getByRole('button',{name:'Create invitation',exact:true}).click();await startedInvitation;const creatingInvitation=bob.getByRole('dialog',{name:'Create invitation',exact:true});await creatingInvitation.getByRole('button',{name:'Creating…',exact:true}).waitFor();assert.equal(await creatingInvitation.getByRole('button',{name:'Close invitation',exact:true}).isDisabled(),true);await bob.keyboard.press('Escape');assert.equal(await creatingInvitation.isVisible(),true);releaseInvitation();
  const link = bob.getByRole("textbox", {
    name: "Invitation link",
    exact: true,
  });
  await link.waitFor();
  const invitation = await link.inputValue();assert.equal(await link.getAttribute('readonly'),'');assert.equal(invitationPosts,1);assert.equal((await pool.query('SELECT count(*)::int AS count FROM tm_invitation WHERE workspace_id=$1 AND email=$2',[betaId,users.Worker.email])).rows[0].count,1);await bob.unroute('**/api/companies/invitations',invitationNetwork);

  await bob.getByRole("dialog",{name:"Invitation created",exact:true}).getByRole("button",{name:"Done",exact:true}).click();
  await bob.getByRole('button',{name:'Refresh invitations',exact:true}).click();await bob.getByRole('row').filter({hasText:users.Worker.email}).waitFor();await bob.getByRole('button',{name:'View latest invitation',exact:true}).click();assert.equal(await bob.getByRole('textbox',{name:'Invitation link',exact:true}).inputValue(),invitation);await bob.getByRole('dialog',{name:'Invitation created',exact:true}).getByRole('button',{name:'Done',exact:true}).click();
  const invitePage = await contexts[2].newPage();
  await invitePage.goto(invitation);
  await invitePage
    .getByRole("button", { name: "Accept invitation", exact: true })
    .click();
  await invitePage.waitForURL("**/tasks");
  await invitePage.goto(`${origin}/tasks`);
  await ready(invitePage);
  assert.equal(
    await invitePage.locator(".workspace-app").getAttribute("data-company-id"),
    betaId,
  );
  assert.equal(
    await invitePage
      .getByRole("button", { name: "Add task", exact: true })
      .count(),
    1,
  );
  assert.ok(
    !(await invitePage.locator("body").innerText()).includes(
      "Alpha private task",
    ),
  );
  // Confirmation cancellation and revocation use only the isolated company.
  await bob.getByRole("button",{name:"Create invitation",exact:true}).click();
  await bob.locator('input[name="email"]').fill("revoke-check@example.test");
  await bob.getByRole("button", { name: "Create invitation", exact: true }).click();
  await bob.getByRole("dialog",{name:"Invitation created",exact:true}).getByRole("button",{name:"Done",exact:true}).click();
  const revokeButton = bob.getByRole("button", { name: "Revoke invitation for revoke-check@example.test", exact: true });
  await revokeButton.waitFor();
  await bob.setViewportSize({ width: 390, height: 844 });
  assert.ok(await bob.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const revokeBox = await revokeButton.boundingBox();
  assert.ok(revokeBox.x >= 0 && revokeBox.x + revokeBox.width <= 390);
  await bob.screenshot({ path: ".artifacts/team-invitation-record-mobile.png", fullPage: true, animations: "disabled" });
  await revokeButton.click();
  const revokeDialog = bob.getByRole("dialog", { name: "Revoke invitation", exact: true });
  await bob.screenshot({ path: ".artifacts/team-revoke-confirmation-mobile.png", animations: "disabled" });
  await revokeDialog.getByRole("button", { name: /^Close / }).click();
  assert.equal((await pool.query("SELECT revoked_at FROM tm_invitation WHERE email=$1", ["revoke-check@example.test"])).rows[0].revoked_at, null);
  await revokeButton.click();
  await revokeDialog.getByRole("button", { name: "Confirm revocation", exact: true }).click();
  await revokeDialog.waitFor({ state: "hidden" });
  await bob.getByRole("row").filter({ hasText: "revoke-check@example.test" }).getByText("Revoked", { exact: true }).waitFor();
  assert.ok((await pool.query("SELECT revoked_at FROM tm_invitation WHERE email=$1", ["revoke-check@example.test"])).rows[0].revoked_at);
  await bob.setViewportSize({ width: 1280, height: 900 });
  console.log("Invitation cancellation preserves access; explicit revocation persists and updates the row: passed");
  // The earlier Alpha editor must not save into Beta after its shared cookie changes.
  await worker.bringToFront();
  await dialog
    .getByRole("button", { name: "Save progress", exact: true })
    .click();
  await dialog.getByRole("alert").waitFor();
  assert.match(
    await dialog.getByRole("alert").innerText(),
    /company selection changed/,
  );
  assert.equal(
    (
      await pool.query("SELECT status FROM tm_task WHERE workspace_id=$1", [
        alphaId,
      ])
    ).rows[0].status,
    "To do",
  );
  assert.equal(
    (
      await pool.query("SELECT status FROM tm_task WHERE workspace_id=$1", [
        betaId,
      ])
    ).rows[0].status,
    "To do",
  );
  await worker.goto(`${origin}/companies`);
  await worker
    .getByRole("button", { name: "Open Alpha Company", exact: true })
    .click();
  await worker.waitForURL("**/tasks");
  await ready(worker);
  assert.equal(
    await worker.getByRole("button", { name: "Add task", exact: true }).count(),
    1,
  );
  await worker
    .getByRole("button", { name: "Alpha private task", exact: true })
    .waitFor();
  await worker.goto(`${origin}/companies`);
  await worker.setViewportSize({ width: 390, height: 844 });
  await worker
    .getByRole("button", { name: "Open Beta Company", exact: true })
    .waitFor();
  assert.ok(
    await worker.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await worker.screenshot({ animations: "disabled",
    path: ".artifacts/companies-mobile.png",
    fullPage: true,
  });
  console.log(
    "Company branding, invitation acceptance, per-company roles and stale-tab write protection: passed",
  );

  assert.equal(
    (await bob.request.get(`${origin}/api/companies/platform`)).status(),
    403,
  );
  await platform.goto(`${origin}/platform`);
  assert.deepEqual(await platform.getByRole("navigation", {name:"Management pages"}).getByRole("link").allTextContents(), ["Companies", "Account settings"]);
  await platform.getByRole("link", {name:"Beta Company",exact:true}).click();
  await platform.waitForURL("**/platform/companies/" + betaId);
  await platform.locator("dt").filter({hasText:/^Company Admin$/}).waitFor();
  assert.equal(await platform.getByRole("heading",{name:"Company administrators",exact:true}).count(),0);
  assert.equal(await platform.getByRole("button",{name:"Open company administration",exact:true}).count(),0);
  await bob.goto(`${origin}/platform/companies/${betaId}`);
  await bob.getByRole("heading",{name:"Platform access required",exact:true}).waitFor();
  await platform.goto(`${origin}/companies`); await platform.waitForURL("**/platform");
  await platform.goto(`${origin}/platform`);
  const betaCard = platform
    .locator("table[aria-label=Companies] tbody tr")
    .filter({ hasText: "Beta Company" });
  await platform
    .getByRole("searchbox", { name: "Search companies", exact: true })
    .fill("Beta");
  await platform.getByRole("button", { name: "Search", exact: true }).click();
  await platform.waitForFunction(
    () => document.querySelectorAll("table[aria-label=Companies] tbody tr").length === 1,
  );
  await platform
    .getByRole("combobox", { name: "Company status", exact: true })
    .selectOption("paused");
  await platform
    .getByRole("heading", { name: "No matching companies", exact: true })
    .waitFor();
  await platform
    .getByRole("combobox", { name: "Company status", exact: true })
    .selectOption("all");
  await betaCard
    .getByRole("button", { name: "Pause company", exact: true })
    .click();
  await platform
    .getByRole("dialog", { name: "Pause company", exact: true })
    .getByRole("button", { name: /^Close / })
    .click();
  assert.equal(
    (
      await pool.query("SELECT suspended FROM tm_workspace WHERE id=$1", [
        betaId,
      ])
    ).rows[0].suspended,
    false,
  );
  await betaCard
    .getByRole("button", { name: "Pause company", exact: true })
    .click();
  await platform
    .getByRole("dialog", { name: "Pause company", exact: true })
    .getByRole("button", { name: "Confirm pause", exact: true })
    .click();
  await betaCard.getByText("Paused", { exact: true }).waitFor();
  await platform.screenshot({ animations: "disabled",
    path: ".artifacts/platform-desktop-light.png",
    fullPage: true,
  });
  await changeTheme(platform,"dark");
  await platform.screenshot({ animations: "disabled",
    path: ".artifacts/platform-desktop-dark.png",
    fullPage: true,
  });
  await platform.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await platform.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const mobileStatus = await betaCard.getByText("Paused", { exact: true }).boundingBox();
  const mobileAction = await betaCard.getByRole("button", { name: "Reactivate company", exact: true }).boundingBox();
  assert.ok(mobileStatus.x + mobileStatus.width <= mobileAction.x, "Company status must remain fully visible beside its mobile action");
  await platform.screenshot({ animations: "disabled",
    path: ".artifacts/platform-mobile-dark.png",
    fullPage: true,
  });
  await platform
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  assert.equal(
    await platform
      .getByRole("navigation", { name: "Management pages", exact: true })
      .isVisible(),
    true,
  );
  await platform.keyboard.press("Escape");
  await platform.getByRole("dialog", { name: "Account navigation", exact: true }).waitFor({ state: "hidden" });
  assert.equal(
    await platform
      .getByRole("navigation", { name: "Management pages", exact: true })
      .isVisible(),
    false,
  );
  await changeTheme(platform,"light");
  await platform.screenshot({ animations: "disabled",
    path: ".artifacts/platform-mobile-light.png",
    fullPage: true,
  });
  await platform.setViewportSize({ width: 1280, height: 900 });
  assert.equal(
    (await bob.request.get(`${origin}/api/workspace/snapshot`)).status(),
    403,
  );
  assert.equal(
    (
      await platform.request.post(`${origin}/api/companies/select`, {
        headers: { Origin: origin },
        data: { id: betaId },
      })
    ).status(),
    403,
  );
  await betaCard
    .getByRole("button", { name: "Reactivate company", exact: true })
    .click();
  await platform
    .getByRole("dialog", { name: "Reactivate company", exact: true })
    .getByRole("button", { name: "Confirm reactivation", exact: true })
    .click();
  await betaCard.getByText("Active", { exact: true }).waitFor();
  assert.equal(
    (await bob.request.get(`${origin}/api/workspace/snapshot`)).status(),
    200,
  );
  assert.equal(
    (await pool.query("SELECT count(*)::int AS count FROM tm_task")).rows[0]
      .count,
    2,
  );
  assert.deepEqual(runtimeErrors, []);
  console.log(
    "Platform privileges, company pause/reactivation and preserved records: passed",
  );
  await contexts[2].clearCookies({ name: "taskmanager-company" });
  await worker.goto(`${origin}/dashboard`);
  await worker.waitForURL("**/companies");
  await worker
    .getByRole("heading", { name: "Choose company", exact: true })
    .waitFor();
  console.log(
    "A fresh login with multiple memberships requires company selection: passed",
  );
  const provisioned=await provision("Provisioned Customer","company-admin@example.test");
  const oldProvisionedCode=provisioned.slug;
  const newProvisionedCode="edited-company-code";
  await platform.goto(`${origin}/platform/companies/${provisioned.id}`);
  await platform.getByRole("button",{name:"Edit code",exact:true}).click();
  const codeDialog=platform.getByRole("dialog",{name:"Edit company code",exact:true});
  await codeDialog.locator('input[name="slug"]').fill("");
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();
  assert.equal(await codeDialog.locator('input[name="slug"]').evaluate(el=>el===document.activeElement && el.validity.valueMissing),true);
  await codeDialog.locator('input[name="slug"]').fill("bad code");
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();
  assert.equal(await codeDialog.locator('input[name="slug"]').evaluate(el=>el===document.activeElement && el.validity.patternMismatch),true);
  await codeDialog.locator('input[name="slug"]').fill("alpha-company");
  const beforeCodeHeight=await codeDialog.evaluate(el=>el.getBoundingClientRect().height);
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();
  await platform.waitForFunction(()=>document.querySelector('[role="dialog"] input[name="slug"]')?.validationMessage.includes("already in use"));
  assert.equal(await codeDialog.locator('p[role="alert"]').count(),0);
  assert.equal(await codeDialog.evaluate(el=>el.getBoundingClientRect().height),beforeCodeHeight);
  await codeDialog.locator('input[name="slug"]').fill(newProvisionedCode);
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();
  await codeDialog.waitFor({state:"hidden"});
  await platform.locator(".company-code-copy code").filter({hasText:newProvisionedCode}).waitFor();
  await platform.reload();
  await platform.locator(".company-code-copy code").filter({hasText:newProvisionedCode}).waitFor();
  const initialCodeVersion=(await pool.query("SELECT version FROM tm_workspace WHERE id=$1",[provisioned.id])).rows[0].version;
  await platform.getByRole("button",{name:"Edit code",exact:true}).click();
  await codeDialog.locator('input[name="slug"]').fill("unsaved-local-code");
  assert.equal((await platform.request.patch(`${origin}/api/companies/platform/${provisioned.id}/code`,{headers:{Origin:origin},data:{slug:"changed-in-another-tab",version:initialCodeVersion}})).status(),200);
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();
  await codeDialog.getByRole("alert").filter({hasText:"details changed"}).waitFor();
  assert.equal(await codeDialog.locator('input[name="slug"]').inputValue(),"unsaved-local-code");
  await codeDialog.getByRole("button",{name:"Reload current code",exact:true}).click();
  await platform.locator(".company-code-copy code").filter({hasText:"changed-in-another-tab"}).waitFor();
  await platform.getByRole("button",{name:"Edit code",exact:true}).click();
  await codeDialog.locator('input[name="slug"]').fill(newProvisionedCode);
  await codeDialog.getByRole("button",{name:"Save code",exact:true}).click();await codeDialog.waitFor({state:"hidden"});
  await platform.locator(".company-code-copy code").filter({hasText:newProvisionedCode}).waitFor();
  const savedCode=(await pool.query("SELECT slug,version FROM tm_workspace WHERE id=$1",[provisioned.id])).rows[0];
  assert.equal(savedCode.slug,newProvisionedCode);
  assert.equal((await platform.request.patch(`${origin}/api/companies/platform/${provisioned.id}/code`,{headers:{Origin:origin},data:{slug:"stale-company-code",version:savedCode.version-1}})).status(),409);
  assert.equal((await bob.request.patch(`${origin}/api/companies/platform/${provisioned.id}/code`,{headers:{Origin:origin},data:{slug:"forged-company-code",version:savedCode.version}})).status(),403);
  await worker.goto(`${origin}/join-company?company=${oldProvisionedCode}`);
  await worker.getByRole("alert").filter({hasText:"Company not found"}).waitFor();
  await worker.getByText("Use another company code",{exact:true}).click();
  await invalidCodePopup(worker,worker.locator('input[name="company"]'),worker.getByRole("button",{name:"Continue",exact:true}),worker.getByRole("region"));
  console.log("Native company-code popups reject spaces, underscores and edge hyphens across signup, chooser and join correction without layout shifts: passed");
  provisioned.slug=newProvisionedCode;
  users.Provisioned={email:"company-admin@example.test"};
  const adminContext=await browser.newContext({extraHTTPHeaders:{"x-forwarded-for":"198.51.100.21"}});
  const companyAdmin=await adminContext.newPage();
  companyAdmin.on("pageerror",error=>runtimeErrors.push(error.message));
  await login(companyAdmin,"Provisioned",process.env.COMPANY_ADMIN_DEFAULT_PASSWORD);
  await companyAdmin.getByRole("heading",{name:"Choose a new password",exact:true}).waitFor();
  const provisionedUser=(await pool.query('SELECT id FROM "user" WHERE email=$1',[users.Provisioned.email])).rows[0];
  assert.equal((await pool.query("SELECT 1 FROM tm_password_setup WHERE user_id=$1",[provisionedUser.id])).rowCount,1);
  for(const path of ["/api/companies","/api/companies/platform","/api/workspace/snapshot","/api/workspace/report"]){
    const blocked=await companyAdmin.request.get(origin+path);
    assert.equal(blocked.status(),403);assert.equal((await blocked.json()).code,"PASSWORD_CHANGE_REQUIRED");
  }
  assert.equal((await companyAdmin.request.post(`${origin}/api/workspace/projects`,{headers:{Origin:origin,"X-Company-ID":provisioned.id},data:{name:"Must not save"}})).status(),403);
  for(const path of ["/admin","/tasks","/companies","/account","/platform"]){
    await companyAdmin.goto(origin+path);await companyAdmin.waitForURL("**/set-password");
    await companyAdmin.getByRole("heading",{name:"Choose a new password",exact:true}).waitFor();
  }
  assert.equal(await companyAdmin.locator(".workspace-sidebar,.management-sidebar").count(),0);
  for(const theme of ["light","dark"]){
    await companyAdmin.evaluate(value=>{localStorage.setItem("coliconstruct-theme",value);window.dispatchEvent(new Event("coliconstruct-theme-change"));},theme);
    for(const width of [1280,390]){
      await companyAdmin.setViewportSize({width,height:900});
      assert.ok(await companyAdmin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await companyAdmin.screenshot({ animations: "disabled",path:`.artifacts/password-setup-${theme}-${width}.png`,fullPage:true});
    }
  }
  const initialPassword=randomBytes(24).toString("hex");
  for(const name of ["currentPassword","newPassword","confirmPassword"])
    await companyAdmin.locator(`input[name="${name}"]`).fill(process.env.COMPANY_ADMIN_DEFAULT_PASSWORD);
  await companyAdmin.getByRole("button",{name:"Save and continue",exact:true}).click();
  await companyAdmin.waitForFunction(()=>{const el=document.querySelector('input[name="newPassword"]');return document.activeElement===el&&el.validity.customError;});
  assert.equal(await companyAdmin.locator("#password").locator('p[role="alert"]').count(),0);
  await companyAdmin.locator('input[name="newPassword"]').fill(initialPassword);
  await companyAdmin.locator('input[name="confirmPassword"]').fill(initialPassword);
  await companyAdmin.locator('input[name="currentPassword"]').fill("wrong-current-password");
  await companyAdmin.getByRole("button",{name:"Save and continue",exact:true}).click();
  await companyAdmin.getByRole("alert").filter({hasText:"Check your current password"}).waitFor();
  assert.equal((await pool.query("SELECT 1 FROM tm_password_setup WHERE user_id=$1",[provisionedUser.id])).rowCount,1);
  await companyAdmin.locator('input[name="currentPassword"]').fill(process.env.COMPANY_ADMIN_DEFAULT_PASSWORD);
  await companyAdmin.getByRole("button",{name:"Save and continue",exact:true}).click();
  await companyAdmin.waitForURL("**/admin");await ready(companyAdmin);
  assert.equal((await pool.query("SELECT 1 FROM tm_password_setup WHERE user_id=$1",[provisionedUser.id])).rowCount,0);
  assert.equal(await companyAdmin.locator(".workspace-app").getAttribute("data-company-id"),provisioned.id);
  assert.equal((await companyAdmin.request.get(`${origin}/api/companies/platform`)).status(),403);
  await companyAdmin.goto(`${origin}/account`);
  await companyAdmin.getByRole("heading",{name:"Password",exact:true}).waitFor();
  const changedPassword=randomBytes(24).toString("hex");
  await companyAdmin.locator('input[name="currentPassword"]').fill(initialPassword);
  await companyAdmin.locator('input[name="newPassword"]').fill(changedPassword);
  await companyAdmin.locator('input[name="confirmPassword"]').fill(changedPassword);
  await companyAdmin.getByRole("button",{name:"Update password",exact:true}).click();
  await companyAdmin.getByRole("status").filter({hasText:"Password updated."}).waitFor();
  await companyAdmin.getByRole("button",{name:"Settings menu",exact:true}).click(); await companyAdmin.getByRole("menuitem",{name:"Sign out",exact:true}).click();
  await companyAdmin.goto(`${origin}/sign-in`);
  await companyAdmin.locator('input[name="email"]').fill(users.Provisioned.email);
  await companyAdmin.locator('input[name="password"]').fill(process.env.COMPANY_ADMIN_DEFAULT_PASSWORD);
  await companyAdmin.getByRole("button",{name:"Sign In",exact:true}).click();
  await companyAdmin.getByRole("alert").filter({hasText:"Unable to sign in"}).waitFor();
  await login(companyAdmin,"Provisioned",changedPassword);await ready(companyAdmin);
  const newCodeContext=await browser.newContext({extraHTTPHeaders:{"x-forwarded-for":"198.51.100.22"}});
  const newCodeMember=await newCodeContext.newPage();
  newCodeMember.on("pageerror",error=>runtimeErrors.push(error.message));
  await newCodeMember.goto(`${origin}/sign-up`);
  await newCodeMember.locator('input[name="companyCode"]').fill(newProvisionedCode);
  await newCodeMember.locator('input[name="name"]').fill("Updated Code Member");
  await newCodeMember.locator('input[name="email"]').fill("code-member@example.test");
  await newCodeMember.locator('input[name="password"]').fill(password);
  await newCodeMember.locator('input[name="confirmPassword"]').fill(password);
  await newCodeMember.getByRole("button",{name:"Create account",exact:true}).click();
  await newCodeMember.waitForURL("**/join-company?company="+newProvisionedCode);
  await newCodeMember.getByRole("status").filter({hasText:"Access requested"}).waitFor();
  const codeIdentity=(await pool.query('SELECT id FROM "user" WHERE email=$1',["code-member@example.test"])).rows[0];
  assert.equal((await pool.query("SELECT workspace_id FROM tm_join_request WHERE user_id=$1",[codeIdentity.id])).rows[0].workspace_id,provisioned.id);
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[codeIdentity.id]);
  await companyAdmin.goto(`${origin}/admin/users`);await ready(companyAdmin);
  await companyAdmin.getByRole("tab", { name: "Account access", exact: true }).click();
  const codeRequest=companyAdmin.locator(".account-request-card").filter({hasText:"code-member@example.test"});
  await codeRequest.getByRole("button",{name:"Activate account",exact:true}).click();await codeRequest.waitFor({state:"hidden"});
  await newCodeMember.getByRole("button",{name:"Check access",exact:true}).click();
  await newCodeMember.getByRole("button",{name:"Open company",exact:true}).click();
  await newCodeMember.waitForURL("**/tasks");await ready(newCodeMember);
  assert.equal(await newCodeMember.locator(".workspace-app").getAttribute("data-company-id"),provisioned.id);
  await newCodeContext.close();
  console.log("Company code editing: duplicate popup, persistence, stale edit recovery, rejected old code and sign-up with the new code: passed");
  assert.equal((await worker.request.post(`${origin}/api/companies/join`,{headers:{Origin:origin},data:{slug:provisioned.slug}})).status(),200);
  await companyAdmin.goto(`${origin}/admin/users`);await ready(companyAdmin);
  await companyAdmin.getByRole("tab", { name: "Account access", exact: true }).click();
  const provisionedRequest=companyAdmin.locator(".account-request-card").filter({hasText:users.Worker.email});
  await provisionedRequest.getByRole("button",{name:"Activate account",exact:true}).click();
  await provisionedRequest.waitFor({state:"hidden"});
  await worker.goto(`${origin}/companies`);
  await worker.getByRole("button",{name:"Open Provisioned Customer",exact:true}).click();
  await worker.waitForURL("**/tasks");await ready(worker);
  assert.equal(await worker.locator(".workspace-app").getAttribute("data-company-id"),provisioned.id);
  assert.equal(await worker.getByRole("button",{name:"Add task",exact:true}).count(),1);
  assert.equal((await worker.request.post(`${origin}/api/companies/platform`,{headers:{Origin:origin},data:{name:"Forbidden",email:users.Worker.email}})).status(),403);
  assert.deepEqual(runtimeErrors,[]);
  await companyAdmin.goto(`${origin}/admin/settings`);await ready(companyAdmin);
  await companyAdmin.getByRole("combobox",{name:"New company owner",exact:true}).selectOption(users.Worker.id);
  await companyAdmin.getByRole("button",{name:"Transfer ownership",exact:true}).click();
  await companyAdmin.getByRole("button",{name:"Confirm ownership transfer",exact:true}).click();
  await companyAdmin.waitForURL("**/tasks");await ready(companyAdmin);
  assert.equal((await companyAdmin.request.get(`${origin}/api/workspace/accounts`)).status(),403);
  await worker.goto(`${origin}/enter?context=company`);await worker.waitForURL("**/admin");await ready(worker);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_membership WHERE workspace_id=$1 AND role='Admin' AND removed_at IS NULL",[provisioned.id])).rows[0].n,1);
  assert.equal((await pool.query("SELECT owner_user_id FROM tm_workspace WHERE id=$1",[provisioned.id])).rows[0].owner_user_id,users.Worker.id);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_platform_admin")).rows[0].n,1);
  console.log("Company Admin handover replaces the sole administrator and immediately removes the outgoing admin's management access: passed");
  await adminContext.close();
  await platformContext.close();
  console.log("Unverified seeded Platform Admin creates a new customer; default password login, password change, member approval and role isolation: passed");
  console.log(
    "Two-company browser-to-database verification passed. No hosted data or accounts changed.",
  );
} finally {
  await browser?.close();
  if (child && child.exitCode === null) {
    child.kill();
    await once(child, "exit").catch(() => {});
  }
  if (pool) await pool.end();
  await socket.stop();
  await db.close();
}
