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
  for (const name of ["Alice", "Bob", "Worker", "Unverified"]) {
    users[name] = (
      await auth.api.signUpEmail({
        body: { name, email: `${name.toLowerCase()}@example.test`, password },
      })
    ).user;
  }
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id<>$1', [
    users.Unverified.id,
  ]);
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
  async function login(page, name) {
    await page.goto(`${origin}/sign-in`);
    await page.locator('input[name="email"]').fill(users[name].email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(url => ["/companies", "/admin", "/tasks"].includes(url.pathname));
  }
  async function changeTheme(page, value) {
    const settings=await page.context().newPage();
    await settings.goto(`${origin}/account`);
    await settings.getByRole("button",{name:value==="dark"?/^Dark/:/^Light/}).click();
    await page.waitForFunction(value=>document.documentElement.dataset.theme===value,value);
    await settings.close();
  }
  async function ready(page) {
    await page
      .getByRole("button", { name: "Refresh data", exact: true })
      .waitFor();
    await page
      .getByText("Refreshing…", { exact: true })
      .waitFor({ state: "hidden" });
  }
  async function create(page, name, slug) {
    await page.goto(`${origin}/companies`);
    await page
      .getByRole("button", { name: "Create company", exact: true })
      .click();
    const createDialog = page.getByRole("dialog", {
      name: "Create company",
      exact: true,
    });
    await createDialog.locator('input[name="name"]').fill(name);
    await createDialog.locator('input[name="slug"]').fill(slug);
    await createDialog
      .getByRole("button", { name: "Create company", exact: true })
      .click();
    await page.waitForURL("**/admin");
    await ready(page);
    return await page.locator(".workspace-app").getAttribute("data-company-id");
  }
  async function projectTask(page, title) {
    await page.goto(`${origin}/admin/projects`);
    await ready(page);
    await page
      .getByRole("button", { name: "New project", exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    await dialog.locator('input[name="name"]').fill(`${title} project`);
    await dialog
      .getByRole("button", { name: "Save project", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    await page.goto(`${origin}/tasks`);
    await ready(page);
    await page.getByRole("button", { name: "New task", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.locator('input[name="title"]').fill(title);
    await dialog.locator('input[name="date"]').fill("");
    if (title === "Alpha private task")
      await dialog
        .locator('select[name="assignee"]')
        .selectOption(users.Worker.id);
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
  await unverified
    .getByRole("button", { name: "Create company", exact: true })
    .waitFor();
  assert.equal(
    await unverified
      .getByRole("button", { name: "Create company", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(
    (
      await unverified.request.post(`${origin}/api/companies`, {
        headers: { Origin: origin },
        data: { name: "Forged", slug: "forged-company" },
      })
    ).status(),
    403,
  );
  const alphaId = await create(alice, "Alpha Company", "alpha-company");
  const betaId = await create(bob, "Beta Company", "beta-company");
  assert.notEqual(alphaId, betaId);
  await worker.goto(`${origin}/companies`);
  await worker
    .getByRole("button", { name: "Join company", exact: true })
    .click();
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
    await worker.getByRole("button", { name: "New task", exact: true }).count(),
    0,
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
  await bob.locator('input[name="email"]').fill(users.Worker.email);
  await bob.locator('select[name="role"]').selectOption("Admin");
  await bob
    .getByRole("button", { name: "Create invitation", exact: true })
    .click();
  const link = bob.getByRole("textbox", {
    name: "Invitation link",
    exact: true,
  });
  await link.waitFor();
  const invitation = await link.inputValue();
  const invitePage = await contexts[2].newPage();
  await invitePage.goto(invitation);
  await invitePage
    .getByRole("button", { name: "Accept invitation", exact: true })
    .click();
  await invitePage.waitForURL("**/admin");
  await invitePage.goto(`${origin}/tasks`);
  await ready(invitePage);
  assert.equal(
    await invitePage.locator(".workspace-app").getAttribute("data-company-id"),
    betaId,
  );
  assert.equal(
    await invitePage
      .getByRole("button", { name: "New task", exact: true })
      .count(),
    1,
  );
  assert.ok(
    !(await invitePage.locator("body").innerText()).includes(
      "Alpha private task",
    ),
  );
  // The earlier Alpha editor must not save into Beta after its shared cookie changes.
  await worker.bringToFront();
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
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
    await worker.getByRole("button", { name: "New task", exact: true }).count(),
    0,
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
  await worker.screenshot({
    path: ".artifacts/companies-mobile.png",
    fullPage: true,
  });
  console.log(
    "Company branding, invitation acceptance, per-company roles and stale-tab write protection: passed",
  );

  await pool.query("INSERT INTO tm_platform_admin(user_id) VALUES ($1)", [
    users.Alice.id,
  ]);
  assert.equal(
    (await bob.request.get(`${origin}/api/companies/platform`)).status(),
    403,
  );
  await alice.goto(`${origin}/platform`);
  assert.deepEqual(await alice.getByRole("navigation", {name:"Management pages"}).getByRole("link").allTextContents(), ["Companies"]);
  await alice.getByRole("link", {name:"Beta Company",exact:true}).click();
  await alice.waitForURL("**/platform/companies/" + betaId);
  await alice.getByRole("heading",{name:"Company administrators",exact:true}).waitFor();
  assert.equal(await alice.getByRole("button",{name:"Open company administration",exact:true}).count(),0);
  await bob.goto(`${origin}/platform/companies/${betaId}`);
  await bob.getByRole("heading",{name:"Platform access required",exact:true}).waitFor();
  await alice.goto(`${origin}/companies`); await alice.waitForURL("**/platform");
  await alice.getByRole("link", {name:"Alpha Company",exact:true}).click();
  await alice.getByRole("button",{name:"Open company administration",exact:true}).click();
  await alice.waitForURL("**/admin"); await ready(alice);
  assert.deepEqual(await alice.locator(".sidebar-nav button").allTextContents(),["Overview","Projects","Tasks","Team","Reports","Settings"]);
  await alice.goto(`${origin}/platform`);
  const betaCard = alice
    .locator(".platform-table tbody tr")
    .filter({ hasText: "Beta Company" });
  await alice
    .getByRole("searchbox", { name: "Search companies", exact: true })
    .fill("Beta");
  await alice.getByRole("button", { name: "Search", exact: true }).click();
  await alice.waitForFunction(
    () => document.querySelectorAll(".platform-table tbody tr").length === 1,
  );
  await alice
    .getByRole("combobox", { name: "Company status", exact: true })
    .selectOption("paused");
  await alice
    .getByRole("heading", { name: "No matching companies", exact: true })
    .waitFor();
  await alice
    .getByRole("combobox", { name: "Company status", exact: true })
    .selectOption("all");
  await betaCard.locator("summary").waitFor();
  await betaCard.locator("summary").click();
  await betaCard
    .getByRole("button", { name: "Pause company", exact: true })
    .click();
  await alice
    .getByRole("dialog", { name: "Pause company", exact: true })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  assert.equal(
    (
      await pool.query("SELECT suspended FROM tm_workspace WHERE id=$1", [
        betaId,
      ])
    ).rows[0].suspended,
    false,
  );
  await betaCard.locator("summary").click();
  await betaCard
    .getByRole("button", { name: "Pause company", exact: true })
    .click();
  await alice
    .getByRole("dialog", { name: "Pause company", exact: true })
    .getByRole("button", { name: "Confirm pause", exact: true })
    .click();
  await betaCard.getByText("Paused", { exact: true }).waitFor();
  await alice.screenshot({
    path: ".artifacts/platform-desktop-light.png",
    fullPage: true,
  });
  await changeTheme(alice,"dark");
  await alice.screenshot({
    path: ".artifacts/platform-desktop-dark.png",
    fullPage: true,
  });
  await alice.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await alice.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await alice.screenshot({
    path: ".artifacts/platform-mobile-dark.png",
    fullPage: true,
  });
  await alice
    .getByRole("button", { name: "Open navigation", exact: true })
    .click();
  assert.equal(
    await alice
      .getByRole("navigation", { name: "Management pages", exact: true })
      .isVisible(),
    true,
  );
  await alice.keyboard.press("Escape");
  assert.equal(
    await alice
      .getByRole("navigation", { name: "Management pages", exact: true })
      .isVisible(),
    false,
  );
  await changeTheme(alice,"light");
  await alice.screenshot({
    path: ".artifacts/platform-mobile-light.png",
    fullPage: true,
  });
  await alice.setViewportSize({ width: 1280, height: 900 });
  assert.equal(
    (await bob.request.get(`${origin}/api/workspace/snapshot`)).status(),
    403,
  );
  assert.equal(
    (
      await alice.request.post(`${origin}/api/companies/select`, {
        headers: { Origin: origin },
        data: { id: betaId },
      })
    ).status(),
    403,
  );
  await betaCard.locator("summary").click();
  await betaCard
    .getByRole("button", { name: "Reactivate company", exact: true })
    .click();
  await alice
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
