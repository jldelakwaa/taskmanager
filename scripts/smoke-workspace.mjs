import { pickTaskDates } from "./pick-task-dates.mjs";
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
async function openTaskCreate(page) {
  const primary = page.getByRole("button", { name: "Add task", exact: true });
  if (await primary.isVisible().catch(() => false)) return primary.click();
  const shortcut = page.getByRole("button", { name: "Add task to To do", exact: true });
  if (await shortcut.isVisible().catch(() => false)) return shortcut.click();
  const table = page.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true });
  if (await table.isVisible().catch(() => false) && !await page.getByRole("region", { name: "Task calendar", exact: true }).count()) { await table.click(); return page.getByRole("button", { name: "Add task", exact: true }).click(); }
  await page.getByRole("button", { name: "To do", exact: true }).click();
  await shortcut.click();
}
const db = await PGlite.create();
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
  async function changeTheme(page, value, waitForIdle = true) {
    if (waitForIdle) await page.waitForLoadState("networkidle");
    const settings=await page.context().newPage();
    await settings.goto(`${origin}/account`);
    await settings.getByRole("button",{name:value==="dark"?/^Dark/:/^Light/}).click();
    await page.waitForFunction(value=>document.documentElement.dataset.theme===value,value);
    await settings.close();
  }
  async function fieldPopup(field, submit, container, message) {
    await container.evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    });
    const height=await container.evaluate(el=>el.getBoundingClientRect().height);
    await submit();
    await field.page().waitForFunction(el=>document.activeElement===el,await field.elementHandle());
    assert.ok(await field.evaluate(el=>!el.validity.valid && Boolean(el.validationMessage)));
    if(message) assert.match(await field.evaluate(el=>el.validationMessage),message);
    assert.ok(Math.abs(await container.evaluate(el=>el.getBoundingClientRect().height)-height)<1,"Validation must not add layout space");
  }
  async function checkTaskFooter(dialog, expectedHeight) {
    const footer = dialog.locator('[data-slot="dialog-footer-host"]');
    const fields = footer.locator("label");
    await fields.first().waitFor();
    assert.deepEqual(await fields.allTextContents(), ["Assignee", "Project"]);
    assert.equal(await footer.evaluate(el => el.offsetHeight), expectedHeight);
    for (const label of await fields.all()) {
      assert.ok(await label.evaluate(el => {
        const picker = el.control;
        if (!picker || picker.tagName !== "BUTTON") return false;
        const title = el.getBoundingClientRect(), button = picker.getBoundingClientRect();
        return title.height > 0 && title.bottom <= button.top && picker.offsetHeight === 32 &&
          el.scrollWidth <= el.clientWidth && picker.getAttribute("aria-label") === el.textContent;
      }));
    }
  }
  async function ready(page, useFixtureMonth = true) {
    await page.getByRole("button", { name: new URL(page.url()).pathname === "/reports" ? "Refresh report" : "Refresh data", exact: true }).waitFor();
    await page.getByText("Refreshing…", { exact: true }).waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.querySelector(".workspace-app")?.getAttribute("data-theme") === (localStorage.getItem("coliconstruct-theme") === "dark" ? "dark" : "light"));
    if (new URL(page.url()).pathname === "/tasks" && !new URL(page.url()).searchParams.has("view") && !await page.getByRole("dialog").count()) {
      await page.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
      if (!useFixtureMonth) return;
      const filters = page.getByRole("button", { name: /^Filters/ });
      if (await filters.getAttribute("aria-expanded") !== "true") await filters.click();
      await page.getByLabel("Task month", { exact: true }).fill("2026-11");
    }
  }
  await login(memberPage, member.email);
  await memberPage.getByRole("heading", { name: "Waiting for team access" }).waitFor();
  await memberPage.route("**/dashboard", async route => {
    if (route.request().headers()["rsc"]) await new Promise(resolve => setTimeout(resolve, 600));
    await route.continue();
  });
  await memberPage.getByRole("button", { name: "Check access", exact: true }).click();
  await memberPage.getByRole("button", { name: "Checking access…", exact: true }).waitFor();
  assert.equal(await memberPage.getByRole("button", { name: "Sign out", exact: true }).isDisabled(), true);
  await memberPage.getByText("Your team access is still pending. Please contact an administrator.", { exact: true }).waitFor();
  await memberPage.unroute("**/dashboard");
  for (const theme of ["light", "dark"]) {
    await changeTheme(memberPage, theme);
    for (const width of [1280, 390]) {
      await memberPage.setViewportSize({ width, height: 844 });
      assert.ok(await memberPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await memberPage.getByRole("button", { name: "Check access", exact: true }).evaluate(el => el.offsetHeight), 36);
      await memberPage.screenshot({ path: `.artifacts/access-pending-${theme}-${width}.png`, animations: "disabled", fullPage: true });
    }
  }
  await changeTheme(memberPage, "light");
  await memberPage.setViewportSize({ width: 1280, height: 900 });
  await memberPage.screenshot({ animations: "disabled", path: ".artifacts/team-access-desktop.png", fullPage: true });
  await memberPage.setViewportSize({ width: 390, height: 844 });
  await memberPage.screenshot({ animations: "disabled", path: ".artifacts/team-access-mobile.png", fullPage: true });
  assert.ok(await memberPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await memberPage.setViewportSize({ width: 1280, height: 900 });
  await login(adminPage, admin.email); await ready(adminPage);
  const headerGeometry=await adminPage.locator(".workspace-topbar").evaluate(header=>({right:header.getBoundingClientRect().right,signOutRight:header.querySelector('[aria-label="Settings menu"]').getBoundingClientRect().right}));
  assert.ok(headerGeometry.right-headerGeometry.signOutRight<=35,"Account controls align to the right header padding");
  const reloadRequests = [];
  const countReloadRequests = request => {
    if (new URL(request.url()).pathname.startsWith("/api/workspace")) reloadRequests.push(request.url());
  };
  adminPage.on("request", countReloadRequests);
  await adminPage.reload(); await ready(adminPage);
  adminPage.off("request", countReloadRequests);
  assert.deepEqual(reloadRequests, [], "Server bootstrap must not refetch team data after hydration");
  for (const theme of ["dark", "light"]) {
    const themeContext = await browser.newContext({ storageState: await adminContext.storageState(), viewport: { width: 1280, height: 900 } });
    await themeContext.addInitScript(value => localStorage.setItem("coliconstruct-theme", value), theme);
    const themePage = await themeContext.newPage();
    // Let the theme bootstrap run, while preventing React from correcting the
    // server's default theme. CSS must already match the saved choice.
    await themePage.route("**/_next/static/**", route => route.request().resourceType() === "script" ? route.abort() : route.continue());
    await themePage.goto(`${origin}/dashboard`, { waitUntil: "domcontentloaded" });
    assert.equal(await themePage.locator("html").getAttribute("data-theme"), theme);
    const screen = themePage.locator(".workspace-app:visible, .page-loading:visible").first();
    await screen.waitFor();
    const expectedColors = theme === "dark" ? ["rgb(15, 29, 45)", "rgb(17, 30, 44)"] : ["rgb(239, 245, 251)", "rgb(240, 245, 250)", "rgb(245, 248, 252)"];
    await themePage.waitForFunction(colors => {
      const element = [...document.querySelectorAll(".workspace-app, .page-loading")].find(node => node.getClientRects().length > 0);
      return element && colors.includes(getComputedStyle(element).backgroundColor);
    }, expectedColors);
    assert.ok(expectedColors.includes(await screen.evaluate(element => getComputedStyle(element).backgroundColor)));
    await themePage.screenshot({ animations: "disabled", path: `.artifacts/before-hydration-${theme}.png`, fullPage: true });
    await themeContext.close();
  }
  console.log("Full reload uses server data with no hydration refetch; light/dark colors apply before React: passed");
  await changeTheme(adminPage,"dark");
  assert.equal(await adminPage.locator(".workspace-topbar").getByRole("button", {name:/Switch to .* mode/}).count(),0);
  assert.equal(await adminPage.locator(".stat-card > strong").first().evaluate(element => getComputedStyle(element).color), "rgb(225, 237, 248)");
  await adminPage.setViewportSize({ width: 390, height: 844 });
  assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await adminPage.screenshot({ animations: "disabled", path: ".artifacts/reload-dark-mobile-final.png", fullPage: true });
  await changeTheme(adminPage,"light");
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  await ready(adminPage);
  let navigationDataLoads = 0;
  const countNavigationLoads = request => {
    const url = new URL(request.url());
    if (request.method() === "GET" && /^\/api\/workspace(?:\/(?:members|directory|projects|tasks|snapshot))?$/.test(url.pathname)) navigationDataLoads++;
  };
  adminPage.on("request", countNavigationLoads);
  await adminPage.evaluate(() => { window.testSidebar = document.querySelector(".workspace-sidebar"); });
  for (const [label, path, heading] of [
    ["Tasks", "/tasks", "Tasks"], ["Projects", "/admin/projects", "Projects"],
    ["Clients", "/admin/clients", "Clients"], ["Manpower & Vehicles", "/admin/availability", "Manpower & Vehicles"],
    ["Team", "/admin/users", "Team"], ["Settings", "/admin/settings", "Settings"],
    ["Overview", "/admin", "Overview"],
  ]) {
    if (label === "Settings") { await adminPage.getByRole("button", { name: "Settings menu", exact: true }).click(); await adminPage.getByRole("menuitem", { name: "Workspace settings", exact: true }).click(); }
    else await adminPage.locator(".sidebar-nav").getByRole("button", { name: new RegExp(`^${label}(?:\\s*\\d+)?$`) }).click();
    await adminPage.waitForURL(`${origin}${path}`);
    assert.equal(await adminPage.locator(".workspace-topbar h1").innerText(), heading);
    assert.equal(await adminPage.evaluate(() => window.testSidebar === document.querySelector(".workspace-sidebar")), true);
    assert.equal(await adminPage.locator(".access-screen, .workspace-data-state").count(), 0);
  }
  await adminPage.goBack(); await adminPage.waitForURL(`${origin}/admin/settings`);
  await adminPage.goForward(); await adminPage.waitForURL(`${origin}/admin`);
  assert.equal(navigationDataLoads, 0, "Page navigation must reuse the loaded team data");
  adminPage.off("request", countNavigationLoads);
  console.log("Sidebar navigation and browser history preserve the shell with no repeated data loads: passed");
  assert.ok(!(await adminPage.locator("body").innerText()).includes("Review structural drawings"));
  assert.ok(!(await adminPage.locator("body").innerText()).includes("Browser sample"));
  assert.equal((await (await adminPage.request.get(`${origin}/api/workspace/tasks`)).json()).items.length, 0);
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  assert.equal(await adminPage.getByRole("button", { name: "Add task", exact: true }).isDisabled(), false);
  for (const theme of ["light", "dark"]) {
    await changeTheme(adminPage, theme);
    for (const width of [1280, 390, 320]) {
      await adminPage.setViewportSize({ width, height: 844 });
      await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
      assert.equal(await adminPage.getByRole("heading", { name: "Start with an active project", exact: true }).count(), 0);
      await openTaskCreate(adminPage);
      const createLayout = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
      assert.equal(await createLayout.locator('[name="status"]').count(), 0);
      assert.equal(await createLayout.locator('[name="dueDate"]').count(), 0);
      assert.equal(await createLayout.locator('[name="project"]').inputValue(), "");
      assert.equal(await createLayout.locator('[name="project"] option').first().innerText(), "None");
      await createLayout.getByRole("button", { name: "Date range", exact: true }).waitFor();
      await createLayout.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))); });
      const formWidth = await createLayout.boundingBox();
      if (width >= 1280) assert.ok(formWidth.width >= 660 && formWidth.width <= 680);
      assert.ok(await createLayout.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.equal(await createLayout.evaluate(el => getComputedStyle(el).borderTopWidth), "0px");
      await checkTaskFooter(createLayout, width < 380 ? 109 : 69);
      assert.match(await createLayout.getByRole("combobox", { name: "Priority", exact: true }).innerText(), /Low/);
      await createLayout.getByRole("combobox", { name: "Priority", exact: true }).click();
      const priorities = adminPage.getByRole("listbox");
      for (const [name, token] of [["High", "--destructive"], ["Medium", "--primary"], ["Low", "--status-success"]]) {
        const option = priorities.getByRole("option", { name, exact: true });
        assert.equal(await option.locator("svg").first().evaluate((el, colorToken) => {
          const sample = document.createElement("span"); sample.style.color = `var(${colorToken})`; document.body.append(sample);
          const matches = getComputedStyle(el).color === getComputedStyle(sample).color; sample.remove(); return matches;
        }, token), true);
      }
      await adminPage.screenshot({ path: `.artifacts/priority-menu-${theme}-${width}.png`, animations: "disabled" });
      await priorities.getByRole("option", { name: "Medium", exact: true }).click();

      const footer = createLayout.locator('[data-slot="dialog-footer-host"]');
      const assigneeBox = await footer.getByRole("button", { name: "Assignee", exact: true }).boundingBox();
      const createBox = await footer.getByRole("button", { name: "Create task", exact: true }).boundingBox();
      const projectBox = await footer.getByRole("button", { name: "Project", exact: true }).boundingBox();
      assert.ok(assigneeBox.x < projectBox.x);
      assert.ok(assigneeBox.height <= 36 && projectBox.height <= 36);
      assert.ok(assigneeBox.width <= 160 && projectBox.width <= 160);
      assert.equal(await footer.locator('.lucide-chevron-down').count(), 0);
      if (width >= 380) {
        assert.ok(projectBox.x + projectBox.width <= createBox.x);
        assert.ok(Math.abs(assigneeBox.y + assigneeBox.height - createBox.y - createBox.height) < 5);
      } else assert.ok(projectBox.y + projectBox.height <= createBox.y);

      await adminPage.screenshot({ path: `.artifacts/task-create-layout-${theme}-${width}.png`, animations: "disabled" });
      await createLayout.getByRole("button", { name: "Close task editor", exact: true }).click();
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/flow-admin-project-setup-${theme}-${width}.png`, animations: "disabled", fullPage: true });
      await adminPage.goto(`${origin}/admin/projects`); await ready(adminPage);
      await adminPage.getByRole("button", { name: "Project", exact: true }).click();
      await adminPage.getByRole("dialog", { name: "Create a project", exact: true }).getByRole("button", { name: /^Close / }).click();
    }
  }
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM tm_project")).rows[0].count, 0, "Onboarding guidance must not create records");
  await changeTheme(adminPage, "light"); await adminPage.setViewportSize({ width: 1280, height: 900 });
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  await openTaskCreate(adminPage);
  const standaloneEditor = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
  await standaloneEditor.locator('[name="title"]').fill("Standalone schedule check");
  await pickTaskDates(standaloneEditor, "2026-11-04", "2026-11-01");
  assert.equal(await standaloneEditor.locator('[name="date"]').inputValue(), "2026-11-01");
  assert.equal(await standaloneEditor.locator('[name="endDate"]').inputValue(), "2026-11-04");
  await standaloneEditor.getByRole("button", { name: "Create task", exact: true }).click();
  await standaloneEditor.waitFor({ state: "hidden" });
  const standaloneRecord = (await pool.query("SELECT id,project_id,status,all_day_date::text AS start,due_date::text AS finish FROM tm_task WHERE title='Standalone schedule check'")).rows[0];
  assert.equal(standaloneRecord.project_id, null); assert.equal(standaloneRecord.status, "To do");
  assert.equal(standaloneRecord.start, "2026-11-01"); assert.equal(standaloneRecord.finish, "2026-11-04");
  await adminPage.reload(); await ready(adminPage);
  await adminPage.getByRole("button", { name: "Standalone schedule check", exact: true }).first().click();
  const standaloneDetails = adminPage.getByRole("dialog", { name: "Task details", exact: true });
  await checkTaskFooter(standaloneDetails, 69);
  assert.equal(await standaloneDetails.locator('[name="project"]').inputValue(), "");
  assert.equal(await standaloneDetails.locator('[name="endDate"]').inputValue(), "2026-11-04");
  await standaloneDetails.getByRole("button", { name: "Close task editor", exact: true }).click();
  await pool.query("DELETE FROM tm_activity WHERE task_id=$1", [standaloneRecord.id]); await pool.query("DELETE FROM tm_task WHERE id=$1", [standaloneRecord.id]);
  await adminPage.reload(); await ready(adminPage);
  console.log("Optional project creation before projects exist, To do default, unified end date, validation correction and reload persistence: passed");
  console.log("Real login, pending membership, empty workspace without sample fallback: passed");

  let releaseAccounts;
  const accountsHeld = new Promise(resolve => { releaseAccounts = resolve; });
  await adminPage.route("**/api/workspace/accounts?*", async route => { await accountsHeld; await route.continue(); }, { times: 1 });
  await adminPage.goto(`${origin}/admin/accounts`); await ready(adminPage);
  const accountsLoading = adminPage.getByRole("status").filter({ hasText: "Loading registered accounts…" });
  await accountsLoading.waitFor();
  for (const theme of ["light", "dark"]) {
    await changeTheme(adminPage, theme, false);
    for (const width of [1280, 390]) {
      await adminPage.setViewportSize({ width, height: 844 });
      assert.equal(await adminPage.locator('.content-loading [data-slot="skeleton"]').count(), 6);
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/accounts-loading-${theme}-${width}.png`, animations: "disabled", fullPage: true });
    }
  }
  releaseAccounts();
  await accountsLoading.waitFor({ state: "hidden" });
  await changeTheme(adminPage, "light");
  await adminPage.setViewportSize({ width: 1280, height: 900 });

  const requestCard = adminPage.locator(".account-request-card").filter({ hasText: member.email });
  await requestCard.waitFor();
  assert.match(await requestCard.innerText(), /Email verified/);
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await adminPage.screenshot({ animations: "disabled", path: ".artifacts/account-requests-mobile.png", fullPage: true });
  assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  await adminPage.screenshot({ animations: "disabled", path: ".artifacts/account-requests-desktop.png", fullPage: true });
  assert.equal(await requestCard.getByRole("combobox").count(),0,"New accounts are Members; administrator replacement uses handover.");
  await adminPage.route("**/api/workspace/members/**", async route => {
    await new Promise(resolve => setTimeout(resolve, 600)); await route.continue();
  }, { times: 1 });
  await requestCard.getByRole("button", { name: "Activate account", exact: true }).click();
  await requestCard.getByRole("button", { name: "Activating…", exact: true }).waitFor();
  await adminPage.getByText("Seed Member now has team access as a member.", { exact: true }).waitFor();
  await requestCard.waitFor({ state: "hidden" });
  assert.equal((await pool.query("SELECT role FROM tm_membership WHERE user_id=$1", [member.id])).rows[0].role, "Member");
  await adminPage.reload(); await ready(adminPage);
  await adminPage.getByRole("heading", { name: "No accounts awaiting access", exact: true }).waitFor();
  await adminPage.getByRole("combobox", { name: "Account access status", exact: true }).selectOption("active");
  await adminPage.locator(".account-request-card").filter({ hasText: member.email }).waitFor();
  assert.equal((await memberPage.request.get(`${origin}/api/workspace/accounts`)).status(), 403);
  console.log("Account requests list, activation, loading states, refreshed persistence, privacy and mobile layout: passed");
  await memberPage.goto(origin+"/tasks"); await memberPage.getByRole("group",{name:"Task view",exact:true}).waitFor();
  assert.equal(await memberPage.getByRole("button", { name: "Board", exact: true }).count(), 0);
  await memberPage.goto(`${origin}/admin`); await memberPage.waitForURL("**/tasks");
  await memberPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
  for (const theme of ["light", "dark"]) {
    await changeTheme(memberPage, theme);
    for (const width of [390, 320]) {
      await memberPage.setViewportSize({ width, height: 844 });
      assert.equal(await memberPage.getByRole("heading", { name: "No tasks assigned yet", exact: true }).count(),0);
      assert.equal(await memberPage.getByRole("link", { name: "Open Projects", exact: true }).count(), 0);
      assert.ok(await memberPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await memberPage.screenshot({ path: `.artifacts/flow-member-no-assignments-${theme}-${width}.png`, animations: "disabled", fullPage: true });
    }
  }
  await changeTheme(memberPage, "light"); await memberPage.setViewportSize({ width: 1280, height: 900 });
  console.log("Admin adds registered user; Member access and admin restriction: passed");
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);


  await adminPage.goto(`${origin}/admin/projects`); await ready(adminPage);
  await adminPage.route("**/api/workspace/projects", async route => {
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary test outage." }) });
  }, { times: 1 });
  await adminPage.getByRole("button", { name: "Project", exact: true }).click();
  await adminPage.getByRole("dialog").locator('input[name="name"]').fill("   ");
  await fieldPopup(adminPage.getByRole("dialog").locator('input[name="name"]'),()=>adminPage.getByRole("button",{name:"Save project",exact:true}).click(),adminPage.getByRole("dialog"),/required/);
  assert.equal(await adminPage.getByRole("dialog").locator('p[role="alert"]').count(),0);
  await adminPage.getByRole("dialog").locator('input[name="name"]').fill("Live project");
  await adminPage.getByRole("button", { name: "Save project", exact: true }).click();
  assert.equal(await adminPage.getByRole("button", { name: "Saving…", exact: true }).isDisabled(), true);
  assert.equal(await adminPage.getByRole("button", { name: "Close project editor", exact: true }).isDisabled(), true);
  await adminPage.keyboard.press("Escape");
  assert.equal(await adminPage.getByRole("dialog").isVisible(), true, "Saving drafts cannot be dismissed");
  await adminPage.getByRole("dialog").getByRole("alert").waitFor();
  assert.equal(await adminPage.getByRole("dialog").locator('input[name="name"]').inputValue(), "Live project");
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM tm_project")).rows[0].count, 0);
  await adminPage.getByRole("button", { name: "Save project", exact: true }).click();
  await adminPage.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM tm_project")).rows[0].count, 1);
  console.log("Failed save preserves draft; explicit retry creates one record: passed");
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  assert.equal(await adminPage.getByRole("heading", { name: "Ready for your first task", exact: true }).count(), 0);
  await openTaskCreate(adminPage);
  let dialog = adminPage.getByRole("dialog");
  await dialog.locator('input[name="title"]').fill("   ");
  await fieldPopup(dialog.locator('input[name="title"]'),()=>dialog.getByRole("button",{name:"Create task",exact:true}).click(),dialog,/required/);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_task")).rows[0].n,0);
  await dialog.locator('input[name="title"]').fill("Shared inspection");
  await dialog.getByLabel("Project", { exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Choose a project", exact: true }).getByRole("textbox", { name: "Search projects" }).fill("Live project");
  await adminPage.getByRole("dialog", { name: "Choose a project", exact: true }).getByRole("button", { name: "Live project", exact: true }).click();
  await dialog.getByRole("button", { name: "Assignee", exact: true }).click();
  const assigneePicker = adminPage.getByRole("dialog", { name: "Choose an assignee", exact: true });
  await assigneePicker.getByRole("textbox", { name: "Search members", exact: true }).fill("Seed Member");
  await assigneePicker.getByRole("button", { name: "Seed Member", exact: true }).click();
  await pickTaskDates(dialog, "2026-11-02");
  await dialog.locator('input[name="time"]').fill("09:00");
  await dialog.locator('input[name="endTime"]').fill("");
  await fieldPopup(dialog.locator('input[name="endTime"]'),()=>dialog.getByRole("button",{name:"Create task",exact:true}).click(),dialog,/end time/);
  await dialog.locator('input[name="endTime"]').fill("10:00");
  const saveSnapshotReads = [];
  const trackSaveRead = request => { if (new URL(request.url()).pathname === "/api/workspace/snapshot") saveSnapshotReads.push(request.url()); };
  adminPage.on("request", trackSaveRead);
  let releaseCreate;
  const heldCreate = new Promise(resolve => { releaseCreate = resolve; });
  await adminPage.route("**/api/workspace/tasks", async route => { await heldCreate; await route.continue(); }, { times: 1 });
  await dialog.getByRole("button", { name: "Create task", exact: true }).click();
  await dialog.getByRole("button", { name: "Creating…", exact: true }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Creating…", exact: true }).isDisabled(), true);
  assert.equal(await dialog.getByRole("button", { name: "Close task editor", exact: true }).isDisabled(), true);
  await adminPage.keyboard.press("Escape"); assert.equal(await dialog.isVisible(), true);
  releaseCreate();
  await dialog.waitFor({ state: "hidden" });
  adminPage.off("request", trackSaveRead); assert.deepEqual(saveSnapshotReads, []);

  const legacyInspection = (await pool.query("SELECT id,version FROM tm_task WHERE title='Shared inspection'")).rows[0];
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${legacyInspection.id}`, { headers: { Origin: origin }, data: { version: legacyInspection.version, dueDate: "2026-11-03" } })).status(), 200);
  const persisted = (await pool.query("SELECT *,due_date::text AS due FROM tm_task WHERE title='Shared inspection'")).rows[0];
  assert.equal(persisted.assignee_id, member.id); assert.equal(persisted.due, "2026-11-03");
  assert.equal(new Date(persisted.scheduled_start).toISOString(), "2026-11-02T01:00:00.000Z");
  await adminPage.reload(); await ready(adminPage); await adminPage.getByText("Shared inspection", { exact: true }).first().waitFor();
  await memberPage.goto(`${origin}/tasks`); await ready(memberPage);
  const memberUiWrites = [];
  const trackMemberWrites = request => { if (new URL(request.url()).pathname.startsWith("/api/") && !["GET", "HEAD"].includes(request.method())) memberUiWrites.push(request.url()); };
  memberPage.on("request", trackMemberWrites);
  for (const theme of ["light", "dark"]) {
    await changeTheme(memberPage, theme);
    for (const width of [1280, 390, 320]) {
      await memberPage.setViewportSize({ width, height: 844 });
      await memberPage.getByText("Shared inspection", { exact: true }).first().click();
      const progressDialog = memberPage.getByRole("dialog", { name: "Task details", exact: true });
      await progressDialog.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
      assert.equal(await progressDialog.getByRole("combobox", { name: "Status", exact: true }).evaluate(el => el === document.activeElement), true);
      assert.equal(await progressDialog.getByRole("button", { name: "View task details and schedule", exact: true }).getAttribute("aria-expanded"), "false");
      const submit = await progressDialog.getByRole("button", { name: "Save progress", exact: true }).boundingBox();
      assert.ok(submit.y >= 0 && submit.y + submit.height <= 844, "Member can reach Save progress without scrolling through task details");
      assert.ok(await progressDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await memberPage.screenshot({ path: `.artifacts/flow-member-status-${theme}-${width}.png`, animations: "disabled" });
      await progressDialog.getByRole("button", { name: "View task details and schedule", exact: true }).click();
      assert.equal(await progressDialog.locator('input[name="title"]').getAttribute("readonly"), "");
      assert.equal(await progressDialog.locator('select[name="assignee"]').count(), 0);
      assert.equal(await progressDialog.locator('input[name="date"]').isDisabled(), true);
      assert.equal(await progressDialog.getByRole("button", { name: "Archive task", exact: true }).count(), 0);
      await progressDialog.getByRole("button", { name: /^Close / }).click();
      await progressDialog.waitFor({ state: "hidden" });
    }
  }
  memberPage.off("request", trackMemberWrites); assert.deepEqual(memberUiWrites, []);
  await changeTheme(memberPage, "light"); await memberPage.setViewportSize({ width: 390, height: 844 });
  await memberPage.getByText("Shared inspection", { exact: true }).first().click();
  dialog = memberPage.getByRole("dialog");
  let releaseStatusFailure;
  const statusHeld = new Promise(resolve => { releaseStatusFailure = resolve; });
  await memberPage.route(`**/api/workspace/tasks/${persisted.id}`, async route => {
    await statusHeld;
    await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary status save failure." }) });
  }, { times: 1 });
  await dialog.locator('select[name="status"]').selectOption("Done");
  await dialog.getByRole("button", { name: "Save progress", exact: true }).click();
  await memberPage.waitForFunction(() => document.querySelector('[role="dialog"] select[name="status"]')?.disabled);
  assert.equal(await dialog.getByRole("button", { name: /^Close / }).isDisabled(), true);
  await memberPage.keyboard.press("Escape"); assert.equal(await dialog.isVisible(), true);
  releaseStatusFailure();
  await dialog.getByRole("alert").filter({ hasText: "Temporary status save failure." }).waitFor();
  assert.equal(await dialog.locator('select[name="status"]').inputValue(), "Done");
  const staleSnapshot = await (await memberPage.request.get(`${origin}/api/workspace/snapshot`)).json();
  let releaseSnapshot;
  const snapshotHeld = new Promise(resolve => { releaseSnapshot = resolve; });
  let refreshReads = 0;
  const trackRefreshReads = request => { if (new URL(request.url()).pathname === "/api/workspace/snapshot") refreshReads++; };
  memberPage.on("request", trackRefreshReads);
  await memberPage.route("**/api/workspace/snapshot*", async route => { await snapshotHeld; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(staleSnapshot) }); }, { times: 1 });
  const focusRead = memberPage.waitForRequest(request => new URL(request.url()).pathname === "/api/workspace/snapshot");
  await memberPage.evaluate(() => { for (let i = 0; i < 5; i++) window.dispatchEvent(new Event("focus")); });
  await focusRead;
  const statusSaved = memberPage.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname === `/api/workspace/tasks/${persisted.id}`);
  await dialog.getByRole("button", { name: "Save progress", exact: true }).click();
  await statusSaved;
  assert.equal(refreshReads, 1, "Repeated focus events share one in-flight refresh");
  const staleDelivered = memberPage.waitForResponse(response => new URL(response.url()).pathname === "/api/workspace/snapshot");
  releaseSnapshot();
  await staleDelivered;
  await dialog.waitFor({ state: "hidden" });
  await ready(memberPage);
  assert.equal(refreshReads, 1, "Confirmed task responses avoid another read and invalidate older snapshots");
  assert.equal(await memberPage.getByRole("combobox", { name: "Status for Shared inspection", exact: true }).innerText(), "Done");
  memberPage.off("request", trackRefreshReads);
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1", [persisted.id])).rows[0].status, "Done");
  await memberPage.getByRole("button", { name: "My tasks", exact: true }).click();
  assert.equal(await memberPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:memberPage.locator("button[aria-label^='Edit ']")}).count(), 1);
  assert.equal(await memberPage.getByRole("button", { name: "Unassigned", exact: true }).count(), 0);
  await memberPage.getByRole("button", { name: "My tasks", exact: true }).click();
  console.log("Project/task CRUD, timezone, database persistence, second-browser progress: passed");

  await adminPage.reload(); await ready(adminPage);
  await openTaskCreate(adminPage);
  dialog = adminPage.getByRole("dialog");
  await dialog.locator('input[name="title"]').fill("Unscheduled review");
  await dialog.getByLabel("Project", { exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Choose a project", exact: true }).getByRole("textbox", { name: "Search projects" }).fill("Live project");
  await adminPage.getByRole("dialog", { name: "Choose a project", exact: true }).getByRole("button", { name: "Live project", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Priority", exact: true }).click();
  await adminPage.getByRole("option", { name: "High", exact: true }).click();
  await pickTaskDates(dialog, ""); await dialog.getByRole("button", { name: "Assignee", exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Choose an assignee", exact: true }).getByRole("button", { name: "Unassigned", exact: true }).click();
  await dialog.getByRole("button", { name: "Create task", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
  assert.match(await adminPage.locator("body").innerText(), /Unscheduled/);
  console.log("Unscheduled/unassigned tasks render without sample fallback or date errors: passed");

  // Verify the new default workflow before the table regression flow.
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage, false);
  const currentMonth = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", timeZone: "Asia/Manila" }).formatToParts(new Date()).filter(part => ["year", "month"].includes(part.type));
  const monthValue = `${currentMonth.find(part => part.type === "year").value}-${currentMonth.find(part => part.type === "month").value}`;
  assert.equal(await adminPage.getByLabel("Task month", { exact: true }).getAttribute("data-period-value"), monthValue);
  assert.equal(await adminPage.getByRole("button", { name: "Table", exact: true }).getAttribute("aria-pressed"), "true");
  let monthlyTable = adminPage.getByRole("region", { name: "Tasks table", exact: true });
  assert.equal(await monthlyTable.getByRole("row").filter({ hasText: "Shared inspection" }).count(), 0);
  assert.equal(await monthlyTable.getByRole("row").filter({ hasText: "Unscheduled review" }).count(), 1);
  assert.equal(await adminPage.getByRole("button", { name: "Archived tasks", exact: true }).count(), 0);
  const reviewFixture = (await pool.query("SELECT id,version FROM tm_task WHERE title='Unscheduled review'")).rows[0];
  const carry = await adminPage.request.patch(`${origin}/api/workspace/tasks/${reviewFixture.id}`, { headers: { Origin: origin }, data: { version: reviewFixture.version, allDayDate: "2026-10-05", scheduledStart: null, scheduledEnd: null } });
  assert.equal(carry.status(), 200);
  await adminPage.reload(); await ready(adminPage, false);
  await monthlyTable.getByRole("row").filter({ hasText: "Unscheduled review" }).waitFor();
  await adminPage.getByRole("button", { name: "Unfinished task", exact: true }).click();
  assert.equal(await monthlyTable.getByRole("row").filter({ hasText: "Unscheduled review" }).count(), 0);
  await adminPage.getByLabel("Task month", { exact: true }).fill("2026-11");
  await monthlyTable.getByRole("row").filter({ hasText: "Shared inspection" }).waitFor();
  const carryRow = await carry.json();
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${reviewFixture.id}`, { headers: { Origin: origin }, data: { version: carryRow.version, allDayDate: null } })).status(), 200);
  await adminPage.getByRole("button", { name: "Daily", exact: true }).click();
  await adminPage.getByLabel("Daily date", { exact: true }).fill("2026-11-02");
  const dailySection = adminPage.getByRole("region", { name: "Daily tasks for Seed Member", exact: true });
  await dailySection.getByRole("button", { name: "Add task", exact: true }).click();
  const dailyEditor = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
  assert.equal(await dailyEditor.locator('input[name="date"]').inputValue(), "2026-11-02");
  assert.equal(await dailyEditor.locator('select[name="assignee"]').inputValue(), member.id);
  assert.equal(await dailyEditor.getByRole("button", { name: "Cancel", exact: true }).count(), 0);
  await dailyEditor.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
  const headerBefore = await dailyEditor.locator('[data-slot="dialog-header"]').boundingBox();
  const footerBefore = await dailyEditor.locator('[data-slot="dialog-footer"]').boundingBox();
  await dailyEditor.locator('[data-slot="dialog-body"]').evaluate(el => { el.scrollTop = el.scrollHeight; });
  assert.equal((await dailyEditor.locator('[data-slot="dialog-header"]').boundingBox()).y, headerBefore.y);
  assert.equal((await dailyEditor.locator('[data-slot="dialog-footer"]').boundingBox()).y, footerBefore.y);
  await adminPage.screenshot({ path: ".artifacts/new-fixed-task-modal.png", animations: "disabled" });
  await dailyEditor.getByRole("button", { name: "Close task editor", exact: true }).click();
  await adminPage.screenshot({ path: ".artifacts/new-daily-view.png", fullPage: true, animations: "disabled" });
  for (const [theme, width] of [["light", 1280], ["dark", 390], ["dark", 320]]) {
    await changeTheme(adminPage, theme); await adminPage.setViewportSize({ width, height: 844 });
    await dailySection.getByRole("button", { name: "Add task", exact: true }).click();
    const compact = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
    await compact.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
    const pinnedHeader = await compact.locator('[data-slot="dialog-header"]').boundingBox();
    const pinnedFooter = await compact.locator('[data-slot="dialog-footer"]').boundingBox();
    await compact.locator('[data-slot="dialog-body"]').evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.equal((await compact.locator('[data-slot="dialog-header"]').boundingBox()).y, pinnedHeader.y);
    assert.equal((await compact.locator('[data-slot="dialog-footer"]').boundingBox()).y, pinnedFooter.y);
    assert.ok(pinnedFooter.y + pinnedFooter.height <= 844);
    assert.ok(await compact.evaluate(el => el.scrollWidth <= el.clientWidth));
    await adminPage.screenshot({ path: `.artifacts/new-modal-${theme}-${width}.png`, animations: "disabled" });
    await compact.getByRole("button", { name: "Close task editor", exact: true }).click();
    assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await adminPage.screenshot({ path: `.artifacts/new-daily-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
  }
  await changeTheme(adminPage, "light"); await adminPage.setViewportSize({ width: 1280, height: 900 });
  const pdfDownload = adminPage.waitForEvent("download");
  await adminPage.getByRole("button", { name: "Export PDF", exact: true }).click();
  await (await pdfDownload).saveAs(".artifacts/daily-export.pdf");
  await adminPage.getByRole("button", { name: "Calendar", exact: true }).click();
  await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-11");
  const newCalendar = adminPage.getByRole("region", { name: "Task calendar", exact: true });
  const calendarEvent = newCalendar.getByRole("button", { name: /Shared inspection/ });
  await calendarEvent.dragTo(newCalendar.getByRole("group", { name: "Calendar day 2026-11-04", exact: true }));
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Close rescheduling", exact: true }).click();
  assert.equal(new Date((await pool.query("SELECT scheduled_start FROM tm_task WHERE id=$1", [persisted.id])).rows[0].scheduled_start).toISOString(), "2026-11-02T01:00:00.000Z");
  await calendarEvent.dragTo(newCalendar.getByRole("group", { name: "Calendar day 2026-11-04", exact: true }));
  let releaseReschedule;
  const heldReschedule = new Promise(resolve => { releaseReschedule = resolve; });
  await adminPage.route("**/api/workspace/tasks/*", async route => { await heldReschedule; await route.continue(); }, { times: 1 });
  adminPage.on("request", trackSaveRead);
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  const pendingReschedule = adminPage.getByRole("dialog", { name: "Reschedule task", exact: true });
  await pendingReschedule.getByRole("button", { name: "Rescheduling…", exact: true }).waitFor();
  assert.equal(await pendingReschedule.getByRole("button", { name: "Rescheduling…", exact: true }).isDisabled(), true);
  await adminPage.keyboard.press("Escape"); assert.equal(await pendingReschedule.isVisible(), true);
  releaseReschedule();
  await pendingReschedule.waitFor({ state: "hidden" });
  adminPage.off("request", trackSaveRead); assert.deepEqual(saveSnapshotReads, []);

  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).waitFor({ state: "hidden" });
  const movedTask = (await pool.query("SELECT version,status,due_date::text AS due,scheduled_start FROM tm_task WHERE id=$1", [persisted.id])).rows[0];
  assert.equal(movedTask.status, "Done"); assert.equal(movedTask.due, "2026-11-03");
  assert.equal(new Date(movedTask.scheduled_start).toISOString(), "2026-11-04T01:00:00.000Z");
  await adminPage.getByLabel("Calendar date mode", { exact: true }).selectOption("deadline");
  await calendarEvent.dragTo(newCalendar.getByRole("group", { name: "Calendar day 2026-11-06", exact: true }));
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).waitFor({ state: "hidden" });
  const deadlineMoved = (await pool.query("SELECT version,due_date::text AS due,scheduled_start FROM tm_task WHERE id=$1", [persisted.id])).rows[0];
  assert.equal(deadlineMoved.due, "2026-11-06"); assert.equal(new Date(deadlineMoved.scheduled_start).toISOString(), "2026-11-04T01:00:00.000Z");
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${persisted.id}`, { headers: { Origin: origin }, data: { version: deadlineMoved.version, scheduledStart: "2026-11-02T01:00:00.000Z", scheduledEnd: "2026-11-02T02:00:00.000Z", dueDate: "2026-11-03" } })).status(), 200);
  console.log("Current-month Table, unfinished carryover, Daily defaults/PDF, fixed modal regions, confirmed calendar moves and deadline isolation: passed");

  await adminPage.goto(`${origin}/tasks`); await ready(adminPage, false);
  await adminPage.getByRole("button", { name: "Table", exact: true }).click();
  await adminPage.getByLabel("Task month", { exact: true }).fill("2026-11");
  await openTaskCreate(adminPage);
  let checklistDialog = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
  await checklistDialog.locator('[name="title"]').fill("Checklist verification");
  await pickTaskDates(checklistDialog, "2026-11-02");
  await checklistDialog.getByRole("button", { name: "Assignee", exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Choose an assignee", exact: true }).getByRole("button", { name: "Seed Member", exact: true }).click();
  await checklistDialog.getByRole("button", { name: "Add subtask", exact: true }).click();
  await checklistDialog.getByLabel("Subtask 1", { exact: true }).fill("Inspect equipment");
  await checklistDialog.getByRole("button", { name: "Add subtask", exact: true }).click();
  assert.equal(await checklistDialog.getByLabel("Subtask 2", { exact: true }).evaluate(el => el === document.activeElement), true);
  await checklistDialog.getByLabel("Subtask 2", { exact: true }).fill("Submit report");
  await checklistDialog.getByRole("button", { name: "Create task", exact: true }).click();
  await checklistDialog.waitFor({ state: "hidden" });
  const checklistId = (await pool.query("SELECT id FROM tm_task WHERE title='Checklist verification'")).rows[0].id;
  await memberPage.goto(`${origin}/tasks`); await ready(memberPage);
  await memberPage.getByRole("button", { name: "Table", exact: true }).click();
  const checklistRow = memberPage.getByRole("row").filter({ has: memberPage.getByRole("button", { name: "Checklist verification", exact: true }) });
  assert.equal(await checklistRow.locator("summary").count(),0);
  const checklistSaved = memberPage.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname === `/api/workspace/tasks/${checklistId}`);
  await checklistRow.getByRole("checkbox", { name: "Complete Inspect equipment", exact: true }).click();
  assert.equal((await checklistSaved).status(), 200);
  await memberPage.waitForFunction(() => !document.querySelector('[aria-label="Refresh data"]').disabled);
  assert.equal(await checklistRow.getByRole("checkbox", { name: "Complete Inspect equipment", exact: true }).isChecked(), true);
  assert.equal(await checklistRow.getByRole("checkbox", { name: "Complete task Checklist verification", exact: true }).count(),0);
  assert.equal(await checklistRow.locator('[data-slot="task-checklist-progress"]').innerText(),"1/2");
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await memberPage.getByRole("button", { name: "Checklist verification", exact: true }).click();
  checklistDialog = memberPage.getByRole("dialog", { name: "Task details", exact: true });
  assert.equal(await checklistDialog.getByRole("button", { name: "Add subtask", exact: true }).count(), 0);
  assert.equal(await checklistDialog.getByRole("checkbox", { name: /Complete subtask 1:/ }).isChecked(), true);
  assert.equal(await checklistDialog.locator('select[name="status"] option').filter({hasText:/^Done$/}).isDisabled(),true);
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1", [checklistId])).rows[0].status, "To do");
  await checklistDialog.getByRole("checkbox", { name: /Complete subtask 2:/ }).check();
  await checklistDialog.getByRole("button", { name: "Save progress", exact: true }).click();
  await checklistDialog.waitFor({ state: "hidden" });
  const completedChecklist = (await pool.query("SELECT status,subtasks FROM tm_task WHERE id=$1", [checklistId])).rows[0];
  assert.equal(completedChecklist.status, "Done"); assert.ok(completedChecklist.subtasks.every(item => item.done));
  await memberPage.reload(); await ready(memberPage);
  await memberPage.getByRole("button", { name: "Table", exact: true }).click();
  await memberPage.getByRole("button", { name: "Checklist verification", exact: true }).click();
  assert.equal(await memberPage.getByRole("checkbox", { name: /Complete subtask 2:/ }).isChecked(), true);
  await memberPage.getByRole("button", { name: "Close task editor", exact: true }).click();
  await pool.query("DELETE FROM tm_activity WHERE task_id=$1", [checklistId]);
  await pool.query("DELETE FROM tm_task WHERE id=$1", [checklistId]);
  await adminPage.reload(); await ready(adminPage);
  console.log("Checklist create/focus, assigned-member checks, derived parent completion, cancellation drafts and reload persistence: passed");

  await adminPage.setViewportSize({ width: 1280, height: 900 });
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage, false);
  await adminPage.mouse.move(800, 100);
  await adminPage.locator(".workspace-sidebar").hover();
  assert.equal(await adminPage.locator(".workspace-sidebar").getAttribute("data-collapsed"), "false");
  await adminPage.mouse.move(800, 100);
  assert.equal(await adminPage.locator(".workspace-sidebar").getAttribute("data-collapsed"), "true");
  await adminPage.locator(".workspace-sidebar").evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
  assert.ok((await adminPage.locator(".workspace-sidebar").boundingBox()).width <= 72);
  await adminPage.locator(".sidebar-nav button").first().focus();
  await adminPage.keyboard.press("Tab");
  await adminPage.mouse.move(800, 100);
  assert.equal(await adminPage.locator(".workspace-sidebar").getAttribute("data-collapsed"), "false", "Keyboard focus keeps navigation expanded");
  await adminPage.locator(".workspace-topbar h1").click();
  assert.equal(await adminPage.locator(".workspace-sidebar").getAttribute("data-collapsed"), "true");
  await adminPage.locator(".sidebar-nav").getByRole("button", { name: "Projects", exact: true }).click();
  await adminPage.waitForURL(`${origin}/admin/projects`); await ready(adminPage, false);
  await adminPage.reload(); await ready(adminPage, false);
  assert.equal(await adminPage.locator(".workspace-sidebar").getAttribute("data-collapsed"), "true");
  await adminPage.locator(".sidebar-nav").getByRole("button", { name: "Tasks", exact: true }).click();
  await adminPage.waitForURL(`${origin}/tasks`); await ready(adminPage, false);
  await adminPage.getByRole("button", { name: "Calendar", exact: true }).click();
  await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-11");
  const poolList = adminPage.getByRole("region", { name: "Calendar tasks", exact: true });
  await poolList.getByRole("button", { name: "Add task to To do", exact: true }).click();
  const todoCreate = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
  assert.equal(await todoCreate.getByLabel("Priority", { exact: true }).innerText(), "Low");
  await todoCreate.getByRole("button", { name: "Close task editor", exact: true }).click();

  const dragItem = poolList.locator("article").filter({ has: adminPage.getByRole("button", { name: "Unscheduled review", exact: true }) });
  const dropDay = adminPage.getByRole("group", { name: "Calendar day 2026-11-07", exact: true });
  await dragItem.dragTo(dropDay);
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Close rescheduling", exact: true }).click();
  assert.equal((await pool.query("SELECT all_day_date FROM tm_task WHERE id=$1", [reviewFixture.id])).rows[0].all_day_date, null);
  await dragItem.dragTo(dropDay);
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  await adminPage.getByRole("dialog").waitFor({ state: "hidden" });
  const scheduledReview = (await pool.query("SELECT status,all_day_date::text AS date FROM tm_task WHERE id=$1", [reviewFixture.id])).rows[0];
  assert.equal(scheduledReview.date, "2026-11-07"); assert.equal(scheduledReview.status, "To do");
  await dropDay.getByRole("button", { name: "Unscheduled review", exact: true }).dragTo(poolList);
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  await adminPage.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal((await pool.query("SELECT all_day_date FROM tm_task WHERE id=$1", [reviewFixture.id])).rows[0].all_day_date, null);
  await poolList.getByRole("button", { name: "Schedule Unscheduled review", exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Schedule task", exact: true }).getByLabel("Schedule date", { exact: true }).fill("2026-11-08");
  await adminPage.getByRole("button", { name: "Review schedule", exact: true }).click();
  await adminPage.getByRole("dialog", { name: "Reschedule task", exact: true }).getByRole("button", { name: "Close rescheduling", exact: true }).click();
  await adminPage.mouse.move(800, 100);
  console.log("Automatic sidebar hover/navigation, calendar task list drag/drop, cancellation, unscheduling and keyboard scheduling: passed");

  // Read-only layout and interaction audit, using the isolated records above.
  const uiWrites = [];
  const trackUiWrites = request => {
    if (new URL(request.url()).pathname.startsWith("/api/") && !["GET", "HEAD"].includes(request.method())) uiWrites.push(request.url());
  };
  adminPage.on("request", trackUiWrites);
  for (const theme of ["light", "dark"]) {
    await changeTheme(adminPage, theme);
    for (const width of [1280, 390]) {
      await adminPage.setViewportSize({ width, height: 900 });
      const suffix = `${theme}-${width}`;
      await adminPage.goto(`${origin}/admin`); await ready(adminPage);
      assert.equal(await adminPage.locator(".stat-card").count(), 4);
      if (width === 390) {
        const firstStat = await adminPage.locator(".stat-card").nth(0).boundingBox();
        const secondStat = await adminPage.locator(".stat-card").nth(1).boundingBox();
        assert.ok(Math.abs(firstStat.y - secondStat.y) < 1, "Dashboard summaries use two columns on phones");
      }
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/dashboard-${suffix}.png`, fullPage: true, animations: "disabled" });
      if (width === 390) {
        const openNavigation = adminPage.getByRole("button", { name: "Open navigation", exact: true });
        await openNavigation.click();
        const navigation = adminPage.getByRole("dialog", { name: "Workspace navigation", exact: true });
        await navigation.waitFor();
        await navigation.getByRole("button", { name: "Close navigation", exact: true }).focus();
        await adminPage.keyboard.press("Shift+Tab");
        assert.ok(await navigation.evaluate(el => el.contains(document.activeElement)), "Mobile navigation traps keyboard focus");
        await adminPage.screenshot({ path: `.artifacts/workspace-navigation-${suffix}.png`, animations: "disabled" });
        await adminPage.keyboard.press("Escape");
        await navigation.waitFor({ state: "hidden" });
        await adminPage.waitForFunction(el => document.activeElement === el, await openNavigation.elementHandle());
        await openNavigation.click();
        await navigation.getByRole("button", { name: "Tasks", exact: true }).click();
        await adminPage.waitForURL(`${origin}/tasks`); await ready(adminPage);
        await navigation.waitFor({ state: "hidden" });
      }

      await adminPage.goto(`${origin}/admin/projects`); await ready(adminPage);
      const projectTable = adminPage.getByRole("region", { name: "Projects table", exact: true });
      await projectTable.getByRole("row").filter({ hasText: "Live project" }).waitFor();
      assert.match(await projectTable.innerText(), /50%/);
      assert.equal(await projectTable.getByRole("progressbar").getAttribute("aria-valuenow"), "50");
      const editBox = await projectTable.getByRole("button", { name: "Edit Live project", exact: true }).boundingBox();
      assert.ok(editBox.x >= 0 && editBox.x + editBox.width <= width, "Project actions remain visible on mobile");
      await adminPage.getByRole("textbox", { name: "Search projects", exact: true }).fill("no project matches");
      await adminPage.getByRole("heading", { name: "No matching projects", exact: true }).waitFor();
      await adminPage.getByRole("textbox", { name: "Search projects", exact: true }).fill("");
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/projects-table-${suffix}.png`, fullPage: true });
      await adminPage.getByRole("button", { name: "Project", exact: true }).click();
      const projectDialog = adminPage.getByRole("dialog");
      await projectDialog.evaluate(async el => {
        await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
      });
      const saveBox = await projectDialog.getByRole("button", { name: "Save project", exact: true }).boundingBox();
      assert.ok(saveBox.height >= 36 && saveBox.height <= 40 && saveBox.width < 180, JSON.stringify(saveBox));
      assert.ok(await projectDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/project-modal-${suffix}.png`, fullPage: true });
      if (width === 390) await adminPage.keyboard.press("Escape");
      else await projectDialog.getByRole("button", { name: /^Close / }).click();
      await projectDialog.waitFor({ state: "hidden" });
      await adminPage.waitForFunction(() => document.activeElement?.textContent?.trim() === "Project");

      const hiddenReads = [];
      const trackHiddenReads = request => { if (/^\/api\/(companies\/invitations|workspace\/accounts)/.test(new URL(request.url()).pathname)) hiddenReads.push(request.url()); };
      adminPage.on("request", trackHiddenReads);
      await adminPage.goto(`${origin}/admin/users`); await ready(adminPage);
      await adminPage.waitForLoadState("networkidle");
      adminPage.off("request", trackHiddenReads);
      assert.deepEqual(hiddenReads, [], "Unopened Team tabs must not fetch invitations or accounts");
      const membersTab = adminPage.getByRole("tab", { name: "Members", exact: true });
      await membersTab.click();
      assert.equal(await membersTab.getAttribute("aria-selected"), "true");
      assert.equal(await adminPage.getByRole("tabpanel").count(), 1);
      const membersTable = adminPage.getByRole("region", { name: "Members table", exact: true });
      if(width>=640)assert.ok((await adminPage.getByRole("textbox",{name:"Search members",exact:true}).boundingBox()).width<=256);
      assert.equal(await membersTab.evaluate(el=>{const sample=document.createElement("span");sample.style.backgroundColor="var(--primary)";document.body.append(sample);const equal=getComputedStyle(el).backgroundColor===getComputedStyle(sample).backgroundColor;sample.remove();return equal;}),true);
      assert.equal(await membersTable.getByRole("button", { name: "Deactivate Seed Admin", exact: true }).isDisabled(), true);
      const deactivateBox = await membersTable.getByRole("button", { name: "Deactivate Seed Member", exact: true }).boundingBox();
      assert.ok(deactivateBox.x >= 0 && deactivateBox.x + deactivateBox.width <= width, "Member actions stay visible on mobile");
      await adminPage.getByRole("textbox", { name: "Search members", exact: true }).fill("no matching member");
      await membersTable.getByRole("heading", { name: "No matching members", exact: true }).waitFor();
      await adminPage.getByRole("textbox", { name: "Search members", exact: true }).fill("");
      await adminPage.getByRole("combobox", { name: "Filter by role", exact: true }).selectOption("Admin");
      assert.equal(await membersTable.getByRole("row").filter({ hasText: "Seed Member" }).count(), 0);
      await adminPage.getByRole("combobox", { name: "Filter by role", exact: true }).selectOption("all");
      await adminPage.getByRole("combobox",{name:"Filter member status",exact:true}).selectOption("inactive");await membersTable.getByRole("heading",{name:"No matching members",exact:true}).waitFor();await adminPage.getByRole("button",{name:"Clear member filters",exact:true}).click();
      await membersTab.press("ArrowRight");
      await adminPage.getByRole("region", { name: "Company invitations", exact: true }).waitFor();
      await adminPage.getByRole("button",{name:"Create invitation",exact:true}).click();
      let invitationDialog=adminPage.getByRole("dialog",{name:"Create invitation",exact:true});await invitationDialog.locator('input[name="email"]').fill("draft@example.test");await invitationDialog.getByRole("button",{name:"Close invitation",exact:true}).click();
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/team-invitations-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.getByRole("tab", { name: "Account access", exact: true }).click();
      await adminPage.getByRole("combobox", { name: "Account access status", exact: true }).waitFor();
      await adminPage.getByRole("combobox", { name: "Account access status", exact: true }).selectOption("active");
      await adminPage.locator(".account-request-card").filter({ hasText: "Seed Member" }).waitFor();
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/team-access-${suffix}.png`, fullPage: true, animations: "disabled" });
      assert.equal(await adminPage.getByRole("tabpanel").count(), 1);
      await adminPage.getByRole("tab", { name: "Invitations", exact: true }).click();
      await adminPage.getByRole("button",{name:"Create invitation",exact:true}).click();invitationDialog=adminPage.getByRole("dialog",{name:"Create invitation",exact:true});assert.equal(await invitationDialog.locator('input[name="email"]').inputValue(), "draft@example.test");await invitationDialog.getByRole("button",{name:"Close invitation",exact:true}).click();
      await invitationDialog.waitFor({state:"hidden"});
      await adminPage.waitForFunction(el=>el===document.activeElement,await adminPage.getByRole("button",{name:"Create invitation",exact:true}).elementHandle());
      await adminPage.getByRole("tab", { name: "Invitations", exact: true }).press("Home");
      await adminPage.waitForFunction(el => el.getAttribute("aria-selected") === "true", await membersTab.elementHandle());
      assert.equal(await membersTab.getAttribute("aria-selected"), "true");
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/team-tabs-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.getByRole("button", { name: "Add member", exact: true }).click();
      const memberDialog = adminPage.getByRole("dialog", { name: "Add registered member", exact: true });
      await fieldPopup(memberDialog.getByRole("textbox", { name: "Registered email", exact: true }), () => memberDialog.getByRole("button", { name: "Save member", exact: true }).click(), memberDialog);
      await memberDialog.getByRole("textbox", { name: "Registered email", exact: true }).fill("draft@example.test");
      assert.ok(await memberDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/member-modal-${suffix}.png`, fullPage: true });
      await memberDialog.getByRole("button", { name: "Close member editor", exact: true }).click();
      await memberDialog.waitFor({ state: "hidden" });
      await adminPage.waitForFunction(() => document.activeElement?.getAttribute("aria-label")==="Add member");


      await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
      const myTasks = adminPage.getByRole("button", { name: "My tasks", exact: true });
      await myTasks.click();
      assert.equal(await myTasks.getAttribute("aria-pressed"), "true");
      assert.equal(await adminPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:adminPage.locator("button[aria-label^='Edit ']")}).count(), 0, "My tasks uses the signed-in user, not the first directory member");
      await myTasks.click();
      const unassigned = adminPage.getByRole("button", { name: "Unassigned", exact: true });
      await unassigned.click();
      assert.equal(await adminPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:adminPage.locator("button[aria-label^='Edit ']")}).count(), 1);
      assert.match(await adminPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:adminPage.locator("button[aria-label^='Edit ']")}).innerText(), /Unscheduled review/);
      await adminPage.getByRole("button", { name: /Clear filters/ }).click();
      assert.equal(await unassigned.getAttribute("aria-pressed"), "false");
      await adminPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
      const filtersButton = adminPage.getByRole("button", { name: /^Filters/ });
      if (await filtersButton.getAttribute("aria-expanded") === "true") await filtersButton.click();
      assert.equal(await filtersButton.getAttribute("aria-expanded"), "false");
      await filtersButton.click();
      await adminPage.getByRole("combobox", { name: "Filter by project", exact: true }).selectOption({label:"Live project"});
      assert.match(await filtersButton.innerText(), /Filters\s*1/);
      await filtersButton.click();
      assert.equal(await adminPage.getByRole("combobox", { name: "Filter by project", exact: true }).isVisible(), false);
      assert.equal(await adminPage.getByRole("region", { name: "Tasks table", exact: true }).locator("tbody tr").count(), 2);
      await adminPage.getByRole("button", { name: /Clear filters/ }).click();
      assert.equal(await adminPage.getByRole("combobox", { name: "Filter by project", exact: true, includeHidden: true }).inputValue(), "all");
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/tasks-table-${suffix}.png`, fullPage: true });
      await adminPage.getByRole("button", { name: "Table", exact: true }).click();
      const taskTable = adminPage.getByRole("region", { name: "Tasks table", exact: true });
      assert.match(await taskTable.getByRole("row").filter({ hasText: "Unscheduled review" }).innerText(), /Unassigned/);
      const firstTask = taskTable.locator("tbody tr").first();
      await taskTable.getByRole("button", { name: "Sort by priority", exact: true }).click();
      assert.match(await firstTask.innerText(), /Unscheduled review/);
      assert.equal(await taskTable.getByRole("columnheader").filter({ hasText: "Priority" }).getAttribute("aria-sort"), "ascending");
      await taskTable.getByRole("button", { name: "Sort by priority", exact: true }).click();
      assert.match(await firstTask.innerText(), /Shared inspection/);
      await taskTable.getByRole("button", { name: "Sort by schedule", exact: true }).click();
      assert.match(await firstTask.innerText(), /Shared inspection/);
      await taskTable.getByRole("button", { name: "Sort by schedule", exact: true }).click();
      assert.match(await firstTask.innerText(), /Shared inspection/);
      assert.match(await taskTable.locator("tbody tr").last().innerText(), /No end/);
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const editTaskBox = await taskTable.getByRole("button", { name: "Edit Unscheduled review", exact: true }).boundingBox();
      assert.ok(editTaskBox.x >= 0 && editTaskBox.x + editTaskBox.width <= width, "Task table actions stay visible on mobile");
      await adminPage.getByRole("textbox", { name: "Search tasks", exact: true }).fill("no matching task");
      await taskTable.getByRole("heading", { name: "No matching tasks", exact: true }).waitFor();
      await adminPage.getByRole("button", { name: /Clear filters/ }).click();
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/tasks-table-${suffix}.png`, fullPage: true });
      await openTaskCreate(adminPage);
      const taskDialog = adminPage.getByRole("dialog");
      await taskDialog.evaluate(async el => {
        await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
      });
      assert.ok(await taskDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.screenshot({ animations: "disabled", path: `.artifacts/task-modal-${suffix}.png`, fullPage: true });
      const createBox = await taskDialog.getByRole("button", { name: "Create task", exact: true }).boundingBox();
      assert.ok(createBox.height >= 36 && createBox.height <= 40 && createBox.width < 180);
      await taskDialog.getByRole("button", { name: /^Close / }).click();
      await adminPage.getByRole("button", { name: "Calendar", exact: true }).click();
      if (width < 640) {
        await adminPage.getByRole("button", { name: "To do", exact: true }).click();
        await adminPage.getByRole("region", { name: "Calendar tasks", exact: true }).getByRole("button", { name: "Unscheduled review", exact: true }).waitFor();
        await adminPage.getByRole("button", { name: "Close To do tasks", exact: true }).click();
        await adminPage.getByRole("button", { name: "Agenda", exact: true }).click();
        const agenda = adminPage.getByRole("region", { name: "Task agenda", exact: true });
        await agenda.waitFor();
        await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-11");
        const scheduledTask = agenda.getByRole("button", { name: "Shared inspection", exact: true }).first();
        await scheduledTask.click();
        await adminPage.getByRole("dialog").waitFor();
        await adminPage.getByRole("dialog").getByRole("button", { name: /^Close / }).click();
        assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await adminPage.screenshot({ path: `.artifacts/tasks-agenda-${suffix}.png`, fullPage: true, animations: "disabled" });
        await adminPage.getByRole("button", { name: "Month", exact: true }).click();
      }
      const calendar = adminPage.getByRole("region", { name: "Task calendar", exact: true });
      await calendar.waitFor();
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-11");
      const dayCell = calendar.getByRole("group", { name: /^Calendar day / }).filter({ hasText: "Shared inspection" }).first();
      const dayValue = (await dayCell.getAttribute("aria-label")).replace("Calendar day ", "");
      await dayCell.getByRole("button", { name: `View tasks for ${dayValue}`, exact: true }).click();
      const dayDialog = adminPage.getByRole("dialog").filter({ has: adminPage.getByRole("tablist", { name: "Day task view", exact: true }) });
      await dayDialog.getByRole("region", { name: "Day tasks table", exact: true }).getByRole("button", { name: "Shared inspection", exact: true }).click();
      const dayTaskDetails = adminPage.getByRole("dialog", { name: "Task details", exact: true });
      await dayTaskDetails.getByRole("button", { name: "Close task editor", exact: true }).click();
      await dayDialog.getByRole("tab", { name: "Timeline", exact: true }).click();
      await dayDialog.getByRole("region", { name: "Hourly task timeline", exact: true }).waitFor();
      assert.ok(await dayDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.screenshot({ path: `.artifacts/calendar-day-timeline-${suffix}.png`, animations: "disabled" });
      assert.equal(await dayDialog.locator('input[type="date"]').count(), 0);
      const dayTitle = await dayDialog.locator('[data-slot="dialog-title"]').innerText();
      await dayDialog.getByRole("button", { name: "Next day", exact: true }).click();
      assert.notEqual(await dayDialog.locator('[data-slot="dialog-title"]').innerText(), dayTitle);
      await dayDialog.getByRole("button", { name: "Previous day", exact: true }).click();
      assert.equal(await dayDialog.locator('[data-slot="dialog-title"]').innerText(), dayTitle);
      await dayDialog.getByRole("tab", { name: "Table", exact: true }).click();
      await adminPage.screenshot({ path: `.artifacts/calendar-day-table-${suffix}.png`, animations: "disabled" });
      await dayDialog.getByRole("button", { name: "Add task", exact: true }).click();
      const dayCreate = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
      assert.equal(await dayCreate.locator('[name="date"]').inputValue(), dayValue);
      assert.equal(await dayCreate.locator('[name="endDate"]').inputValue(), dayValue);
      await dayCreate.getByRole("button", { name: "Close task editor", exact: true }).click();
      await dayDialog.getByRole("button", { name: "Close day tasks", exact: true }).click();
      const calendarTitle = adminPage.getByRole("heading", { level: 3 }).filter({ hasText: /20\d{2}/ });
      const initialMonth = await calendarTitle.innerText();
      await adminPage.getByRole("button", { name: "Next month", exact: true }).click();
      assert.notEqual(await calendarTitle.innerText(), initialMonth);
      await adminPage.getByRole("button", { name: "Previous month", exact: true }).click();
      assert.equal(await calendarTitle.innerText(), initialMonth);
      await adminPage.getByRole("button", { name: "Today", exact: true }).click();
      await adminPage.waitForFunction(() => {
        const today = document.querySelector('[aria-label="Task calendar"] [aria-current="date"]')?.getBoundingClientRect();
        return today && today.x >= 0 && today.right <= innerWidth;
      });
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/tasks-calendar-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-12");
      await calendar.getByRole("button", { name: /Christmas Day.*Regular holiday/ }).waitFor();
      await calendar.getByRole("button", { name: /Local planning day.*Cebu City/ }).waitFor();
      const holidayButton = calendar.getByRole("button", { name: /Christmas Day.*Regular holiday/ });
      if (width >= 640) assert.match(await holidayButton.innerText(), /\+1/);
      else assert.match(await holidayButton.getAttribute("aria-label"), /Community reminder/);
      const holidayBox = await holidayButton.boundingBox();
      const dateBox = await calendar.getByRole("button", { name: "View tasks for 2026-12-25", exact: true }).boundingBox();
      assert.equal(holidayBox.y, dateBox.y, "Holiday text stays beside the date instead of taking task rows");
      assert.ok(holidayBox.height <= 36);
      await holidayButton.focus(); await holidayButton.press("Enter");
      const holidayDialog = adminPage.getByRole("dialog", { name: "Holidays · Dec 25, 2026", exact: true });
      await holidayDialog.getByRole("heading", { name: "Christmas Day", exact: true }).waitFor();
      await holidayDialog.getByRole("heading", { name: "Community reminder", exact: true }).waitFor();
      assert.match(await holidayDialog.getByRole("link", { name: "View source for Christmas Day", exact: true }).getAttribute("href"), /^https:\/\//);
      assert.ok(await holidayDialog.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.keyboard.press("Escape"); await holidayDialog.waitFor({ state: "hidden" });
      await adminPage.waitForFunction(el => document.activeElement === el, await holidayButton.elementHandle());
      const cellColor = date => calendar.getByRole("group", { name: `Calendar day ${date}`, exact: true }).evaluate(el => getComputedStyle(el).backgroundColor);
      assert.notEqual(await cellColor("2026-12-20"), await cellColor("2026-12-18"), "Sunday cells receive a distinct background");
      assert.notEqual(await cellColor("2026-12-25"), await cellColor("2026-12-18"), "National non-working holidays tint the day");
      assert.equal(await cellColor("2026-12-27"), await cellColor("2026-12-20"), "An observance does not turn Sunday into a nationwide holiday");
      assert.equal(await cellColor("2026-12-26"), await cellColor("2026-12-19"), "Local holidays do not imply a nationwide day off");
      await adminPage.getByRole("button", { name: "Refresh data", exact: true }).waitFor({ state: "visible" });
      assert.equal(await adminPage.getByRole("combobox", { name: "Holiday display", exact: true }).count(), 0);
      assert.equal(await calendar.getByRole("button", { name: /Local planning day/ }).count(), 1);
      await adminPage.getByRole("button", { name: "Refresh data", exact: true }).click();
      await calendar.getByRole("button", { name: /New holiday announcement/ }).waitFor();
      const readsBeforeMonth = holidayReads.length;
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2027-01");
      await calendar.getByRole("button", { name: /New Year's Day.*Regular holiday/ }).waitFor();
      assert.equal(holidayReads.length, readsBeforeMonth, "Month changes reuse the already loaded year dates");
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-12");
      holidayOffline = true;
      await adminPage.getByRole("button", { name: "Refresh data", exact: true }).click();
      await adminPage.getByRole("status").filter({ hasText: "Some holiday sources are unavailable" }).waitFor();
      assert.equal(await calendar.getByRole("button", { name: /Christmas Day.*Regular holiday/ }).isVisible(), true);
      holidayOffline = false;
      await adminPage.getByRole("button", { name: "Refresh data", exact: true }).click();
      await adminPage.getByRole("status").filter({ hasText: "Holidays updated" }).waitFor();
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/calendar-holidays-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-11");
      assert.notEqual(await cellColor("2026-11-01"), await cellColor("2026-11-02"), "Sunday holidays get a stronger tint than weekday holidays");
      assert.notEqual(await cellColor("2026-11-01"), await cellColor("2026-11-08"));
      const sundayHoliday = calendar.getByRole("group", { name: "Calendar day 2026-11-01", exact: true });
      assert.notEqual(await sundayHoliday.evaluate(el => getComputedStyle(el).borderTopColor), "rgba(0, 0, 0, 0)");
      assert.equal(await adminPage.getByText(/Tasks use their scheduled dates/).count(), 0);
      assert.equal(await adminPage.getByText(/Auto-check every 15 minutes/).count(), 0);
      assert.equal(await adminPage.getByRole("button", { name: "Holiday types and sources", exact: true }).count(), 0);
      assert.equal(await adminPage.getByRole("dialog", { name: "Holiday types and sources", exact: true }).count(), 0);
      assert.equal(await adminPage.locator(".page-heading").count(), 0);
      assert.equal(await adminPage.getByRole("button", { name: "Add task", exact: true }).count(), 0);
      const calendarDaysVisible = await calendar.getByRole("group", { name: /^Calendar day / }).evaluateAll(elements => elements.every(element => { const rect=element.getBoundingClientRect(); return rect.top>=0 && rect.bottom<=innerHeight+1; }));
      assert.equal(calendarDaysVisible, true);
      await adminPage.screenshot({ path: `.artifacts/tasks-sticky-${suffix}.png`, fullPage: false, animations: "disabled" });
      assert.equal(await adminPage.getByRole("button", { name: /^Filters/ }).count(), 0);
      await openTaskCreate(adminPage);
      await adminPage.getByRole("dialog").getByRole("button", { name: /^Close / }).click();
      await adminPage.evaluate(() => window.scrollTo(0, 0));
      await adminPage.screenshot({ path: `.artifacts/calendar-sunday-holidays-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-02");
      assert.equal(await cellColor("2026-02-25"), await cellColor("2026-02-26"), "Special working holidays remain working days");
      await adminPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
      await adminPage.getByRole("button", { name: /^Filters/ }).click();
      await adminPage.goto(`${origin}/reports?date=2026-11-02&view=planned`); await ready(adminPage);
      await adminPage.getByRole("button", { name: /Shared inspection/ }).waitFor();
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/report-planned-${suffix}.png`, fullPage: true, animations: "disabled" });
      const reportAuditDate = (await pool.query("SELECT (min(created_at) AT TIME ZONE 'Asia/Manila')::date::text AS date FROM tm_activity")).rows[0].date;
      await adminPage.getByRole("textbox", {name:"Report date",exact:true}).fill(reportAuditDate);
      await adminPage.waitForURL(`**date=${reportAuditDate}*`);
      await adminPage.getByRole("tab", { name: "Activity", exact: true }).click();
      await adminPage.waitForURL("**view=activity*");
      await adminPage.getByRole("region", { name: "Daily activity", exact: true }).locator(".activity-event").first().waitFor();
      const activityInfoButton = adminPage.getByRole("button", { name: "Activity information", exact: true });
      await activityInfoButton.click();
      const activityInfo = adminPage.getByRole("dialog", { name: "Activity information", exact: true });
      await activityInfo.getByText(/A task can appear in several status counts/).waitFor();
      assert.ok(await activityInfo.evaluate(el => el.scrollWidth <= el.clientWidth));
      await adminPage.keyboard.press("Escape"); await activityInfo.waitFor({ state: "hidden" });
      await adminPage.waitForFunction(el => document.activeElement === el, await activityInfoButton.elementHandle());
      assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await adminPage.screenshot({ path: `.artifacts/report-activity-${suffix}.png`, fullPage: true, animations: "disabled" });
      await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
    }
  }
  await changeTheme(adminPage, "light");
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  for (const theme of ["light", "dark"]) {
    await changeTheme(adminPage, theme);
    for (const width of [1280, 390]) {
      await adminPage.setViewportSize({ width, height: 844 });
      for (const path of ["/admin/settings", "/settings", "/team"]) {
        await adminPage.goto(`${origin}${path}`);
        if (path === "/settings") {
          await adminPage.waitForURL("**/account");
          await adminPage.getByRole("heading",{name:"Account settings",exact:true}).waitFor();
        } else await ready(adminPage);
        assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} ${theme} ${width} fits`);
        await adminPage.screenshot({ path: `.artifacts/ui-settings-${path.slice(1).replaceAll("/", "-")}-${theme}-${width}.png`, fullPage: true, animations: "disabled" });
      }
    }
  }
  await changeTheme(adminPage, "light");
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  adminPage.off("request", trackUiWrites);
  assert.deepEqual(uiWrites, [], "UI audit must not submit business writes");
  console.log("Projects table, compact modals, team tabs and keyboard navigation, task filters and unassigned labels: passed at desktop/mobile in both themes without business writes");


  await adminPage.reload(); await ready(adminPage); await adminPage.getByText("Shared inspection", { exact: true }).first().click();
  dialog = adminPage.getByRole("dialog"); await dialog.locator('input[name="title"]').fill("Unsaved draft");
  const current = (await adminPage.request.get(`${origin}/api/workspace/tasks`)).json();
  const version = (await current).items.find(item => item.id === persisted.id).version;
  const changed = await adminPage.request.patch(`${origin}/api/workspace/tasks/${persisted.id}`, { headers: { Origin: origin }, data: { version, status: "On Hold" } }); assert.equal(changed.status(), 200);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.getByRole("alert").waitFor(); assert.match(await dialog.getByRole("alert").innerText(), /changed/);
  assert.equal(await dialog.locator('input[name="title"]').inputValue(), "Unsaved draft");
  await dialog.getByRole("button", { name: "Reload latest task" }).click(); await ready(adminPage);
  assert.equal((await pool.query("SELECT title FROM tm_task WHERE id=$1", [persisted.id])).rows[0].title, "Shared inspection");
  console.log("409 conflict preserves draft; explicit discard/reload: passed");

  const forbidden = await memberPage.request.post(`${origin}/api/workspace/projects`, { headers: { Origin: origin }, data: { name: "Forbidden" } }); assert.equal(forbidden.status(), 403);
  const lookup = await memberPage.request.post(`${origin}/api/workspace/member-lookup`, { headers: { Origin: origin }, data: { email: admin.email } }); assert.equal(lookup.status(), 403);
  const directory = await memberPage.request.get(`${origin}/api/workspace/directory`); assert.ok(!(await directory.text()).includes(admin.email));
  console.log("Direct-request role enforcement and directory email privacy: passed");

  const activityDate = (await pool.query("SELECT (created_at AT TIME ZONE 'Asia/Manila')::date::text AS date FROM tm_activity WHERE task_id=$1 AND actor_id=$2 ORDER BY id DESC LIMIT 1", [persisted.id, member.id])).rows[0].date;
  const currentTask = (await (await adminPage.request.get(`${origin}/api/workspace/tasks`)).json()).items.find(item => item.id === persisted.id);
  const reassigned = await adminPage.request.patch(`${origin}/api/workspace/tasks/${persisted.id}`, { headers: { Origin: origin }, data: { version: currentTask.version, assigneeId: admin.id, title: "Reassigned inspection" } });
  assert.equal(reassigned.status(), 200);
  await memberPage.goto(`${origin}/reports?date=${activityDate}`); await ready(memberPage);
  const memberFeed = memberPage.getByRole("region", { name: "Daily activity", exact: true });
  await memberFeed.locator(".activity-event").first().waitFor();
  assert.match(await memberFeed.innerText(), /Shared inspection/);
  assert.ok(!(await memberFeed.innerText()).includes("Reassigned inspection"));
  assert.equal(await memberFeed.locator(".activity-summary > div").filter({ hasText: "Completed" }).locator("strong").innerText(), "1");
  await memberFeed.getByRole("button", { name: "View task history", exact: true }).first().click();
  const historyDialog = memberPage.getByRole("dialog", { name: "Task history", exact: true });
  await historyDialog.locator(".activity-event").first().waitFor();
  assert.equal(await historyDialog.locator(".activity-event").count(), 1);
  assert.ok(!(await historyDialog.innerText()).includes("Reassigned inspection"));
  const nestedInfoButton = historyDialog.getByRole("button", { name: "Activity information", exact: true });
  await nestedInfoButton.click();
  const nestedInfo = memberPage.getByRole("dialog", { name: "Activity information", exact: true });
  await nestedInfo.getByText(/Times use/).waitFor();
  await nestedInfo.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
  await memberPage.waitForFunction(el => el.contains(document.activeElement), await nestedInfo.elementHandle());
  await memberPage.keyboard.press("Escape"); await nestedInfo.waitFor({ state: "hidden" });
  await memberPage.waitForFunction(el => document.activeElement === el, await nestedInfoButton.elementHandle());
  assert.equal(await historyDialog.isVisible(), true, "Closing activity information preserves the underlying task-history dialog");
  await historyDialog.getByRole("button", { name: "Close task history", exact: true }).click();
  const forbiddenReport = await memberPage.request.get(`${origin}/api/workspace/report?date=${activityDate}&userId=${admin.id}`);
  assert.equal(forbiddenReport.status(), 403);
  const reassignedRow = await reassigned.json();
  const restoredTask = await adminPage.request.patch(`${origin}/api/workspace/tasks/${persisted.id}`, { headers: { Origin: origin }, data: { version: reassignedRow.version, assigneeId: member.id, title: "Shared inspection" } });
  assert.equal(restoredTask.status(), 200);
  console.log("Historical work stays attributed after reassignment; former-assignee history stays scoped: passed");

  await pool.query(`INSERT INTO tm_activity(workspace_id,task_id,actor_id,event_type,before_value,after_value,created_at)
    SELECT t.workspace_id,t.id,$2,'task.updated',to_jsonb(t),to_jsonb(t),($3::date + TIME '12:00') AT TIME ZONE 'Asia/Manila'
    FROM tm_task t CROSS JOIN generate_series(1,55) WHERE t.id=$1`, [persisted.id, member.id, activityDate]);
  await adminPage.goto(`${origin}/reports?date=${activityDate}&user=${member.id}&project=${persisted.project_id}`); await ready(adminPage);
  const feed = adminPage.getByRole("region", { name: "Daily activity", exact: true });
  await feed.locator(".activity-event").first().waitFor();
  assert.equal(await feed.locator(".activity-event").count(), 50);
  assert.equal(await feed.locator(".activity-summary > div").filter({ hasText: "Completed" }).locator("strong").innerText(), "1");
  await feed.getByRole("button", { name: "Load more activity", exact: true }).click();
  await feed.locator(".activity-event").nth(55).waitFor();
  await feed.getByRole("button", { name: "Load more activity", exact: true }).waitFor({ state: "hidden" });
  assert.equal(await feed.locator(".activity-event").count(), 56);
  await adminPage.reload(); await ready(adminPage);
  assert.equal(await adminPage.locator('select[name="reportUser"]').inputValue(), member.id);
  assert.equal(await adminPage.locator('select[name="reportProject"]').inputValue(), persisted.project_id);
  await adminPage.getByRole("tab", { name: "Scheduled tasks", exact: true }).click();
  await adminPage.waitForURL("**view=planned*");
  await adminPage.getByRole("textbox", {name:"Report date",exact:true}).fill("2026-11-02");
  await adminPage.waitForURL("**date=2026-11-02*");
  await adminPage.getByRole("button", { name: /Shared inspection/ }).first().click();
  const taskEditor = adminPage.getByRole("dialog", { name: "Task details", exact: true });
  assert.equal(await taskEditor.locator(".task-history-panel").count(), 0);
  assert.equal(await taskEditor.getByRole("button", { name: "Archive task", exact: true }).count(), 0);
  const historyIcon = taskEditor.locator('[data-slot="dialog-header"]').getByRole("button", { name: "View task history", exact: true });
  await taskEditor.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
  const historyBox = await historyIcon.boundingBox(), closeBox = await taskEditor.getByRole("button", { name: "Close task editor", exact: true }).boundingBox();
  assert.ok(historyBox.x < closeBox.x && Math.abs(historyBox.y - closeBox.y) < 1);
  await historyIcon.click();
  const editorHistory = adminPage.getByRole("dialog", { name: "Task history", exact: true });
  const taskTimeline = editorHistory.getByRole("region", { name: "Task history events", exact: true });
  await taskTimeline.locator(".activity-event").first().waitFor();
  await taskTimeline.getByRole("button", { name: "Load more activity", exact: true }).click();
  await taskTimeline.getByText("Created", { exact: true }).waitFor();
  await taskTimeline.getByRole("button", { name: "Load more activity", exact: true }).waitFor({ state: "hidden" });
  assert.match(await taskTimeline.innerText(), /Seed Admin/); assert.match(await taskTimeline.innerText(), /Seed Member/);
  assert.match(await taskTimeline.innerText(), /Created/); assert.match(await taskTimeline.innerText(), /Completed/);
  const originalVersion = (await pool.query("SELECT version FROM tm_task WHERE id=$1", [persisted.id])).rows[0].version;
  await taskTimeline.getByRole("button", { name: "Refresh activity", exact: true }).click();
  await taskTimeline.locator(".activity-event").first().waitFor();
  assert.equal((await pool.query("SELECT version FROM tm_task WHERE id=$1", [persisted.id])).rows[0].version, originalVersion);
  await editorHistory.getByRole("button", { name: "Close task history", exact: true }).click();
  assert.equal(await historyIcon.evaluate(el => el === document.activeElement), true);
  await taskEditor.getByRole("button", { name: "Close task editor", exact: true }).click();
  await adminPage.getByRole("tab", { name: "Activity", exact: true }).click();
  await adminPage.waitForURL("**view=activity*");
  await adminPage.getByRole("textbox", {name:"Report date",exact:true}).fill(activityDate);
  await adminPage.waitForURL(`**date=${activityDate}*`);
  await adminPage.getByRole("region", { name: "Daily activity", exact: true }).locator(".activity-event").first().waitFor();
  mkdirSync(".artifacts", { recursive: true });
  await adminPage.screenshot({ animations: "disabled", path: ".artifacts/daily-activity-desktop.png" });
  await changeTheme(adminPage,"dark");
  await adminPage.setViewportSize({ width: 390, height: 844 });
  assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await adminPage.screenshot({ animations: "disabled", path: ".artifacts/daily-activity-mobile-dark.png" });
  await adminPage.getByRole("button", { name: "View task history", exact: true }).first().click();
  const mobileHistory = adminPage.getByRole("dialog", { name: "Task history", exact: true });
  await mobileHistory.locator(".activity-event").first().waitFor();
  assert.ok(await mobileHistory.evaluate(element => element.scrollWidth <= element.clientWidth));
  await mobileHistory.evaluate(async el => { await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {}))); });
  await adminPage.screenshot({ path: ".artifacts/task-history-mobile-dark.png", animations: "disabled" });
  await mobileHistory.getByRole("button", { name: "Close task history", exact: true }).click();
  await changeTheme(adminPage,"light");
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  console.log("Daily actor/project/date filters, complete pagination, planned mode, and read-only task history: passed");

  await adminPage.goto(`${origin}/admin/settings`); await ready(adminPage);
  await adminPage.locator('input[name="name"]').fill("   ");
  await fieldPopup(adminPage.locator('input[name="name"]'),()=>adminPage.getByRole("button",{name:"Save settings",exact:true}).click(),adminPage.locator("form"),/required/);
  await adminPage.locator('input[name="name"]').fill("Shared company");
  await adminPage.locator('select[name="weekStartsOn"]').selectOption("Monday");
  await adminPage.getByRole("button", { name: "Save settings", exact: true }).click();
  await adminPage.getByText("Workspace settings saved for the team.", { exact: true }).waitFor();
  await memberPage.goto(`${origin}/calendar`); await ready(memberPage);
  await memberPage.getByRole("button", { name: "Open navigation", exact: true }).click();
  assert.match(await memberPage.getByRole("dialog", { name: "Workspace navigation", exact: true }).innerText(), /Shared company/);
  await memberPage.getByRole("button", { name: "Close navigation", exact: true }).click();
  await memberPage.getByLabel("Calendar month", { exact: true }).waitFor();
  await memberPage.screenshot({ path: ".artifacts/member-calendar-before-month.png", fullPage: true });
  const monthChoice = memberPage.getByRole("button", { name: "Month", exact: true });
  if (memberPage.viewportSize().width < 640) await monthChoice.click();
  await memberPage.getByRole("region", { name: "Task calendar", exact: true }).getByRole("button", { name: /^View tasks for/ }).first().click();
  await memberPage.getByRole("dialog").getByRole("button", { name: /^View report for/ }).click();
  await memberPage.waitForURL("**/reports?date=*"); await ready(memberPage);
  assert.ok(new URL(memberPage.url()).searchParams.has("date"));
  assert.equal(await memberPage.getByRole("textbox", {name:"Report date",exact:true}).getAttribute('data-period-value'), new URL(memberPage.url()).searchParams.get("date"));
  console.log("Shared settings and calendar/report date navigation: passed");

  await adminPage.goto(`${origin}/admin/projects`); await ready(adminPage);
  await adminPage.getByRole("button", { name: /Edit/, exact: false }).first().click();
  await adminPage.getByRole("dialog").locator('input[name="name"]').fill("Renamed project");
  await adminPage.getByRole("button", { name: "Save project", exact: true }).click(); await adminPage.getByRole("dialog").waitFor({ state: "hidden" });
  await memberPage.goto(`${origin}/tasks`); await ready(memberPage); await memberPage.getByText("Renamed project",{exact:true}).first().waitFor({state:"attached"});
  await adminPage.goto(`${origin}/team`); await ready(adminPage);
  await adminPage.route("**/api/workspace/snapshot*", route => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Temporary read failure." }) }), { times: 1 });
  await adminPage.getByRole("button", { name: "Refresh data", exact: true }).click();
  await adminPage.getByRole("alert").getByText("Temporary read failure.", { exact: true }).waitFor();
  assert.ok(!(await adminPage.locator("body").innerText()).includes("Browser sample"));
  await adminPage.getByRole("button", { name: "Refresh data", exact: true }).click(); await ready(adminPage);
  console.log("Failed load never falls back to samples; retry restores database view: passed");
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  await adminPage.getByRole("button", { name: "Unscheduled review", exact: true }).click();
  dialog = adminPage.getByRole("dialog");
  const localToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await pickTaskDates(dialog, "", localToday);
  await dialog.getByRole("button", { name: "Save", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  const reviewCard = adminPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:adminPage.locator("button[aria-label^='Edit ']")}).filter({ hasText: "Unscheduled review" });
  const progressResponse = adminPage.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));
  await reviewCard.getByRole("combobox",{name:"Status for Unscheduled review"}).click();await adminPage.getByRole("option",{name:"In progress",exact:true}).click();
  assert.equal((await progressResponse).status(), 200);
  await ready(adminPage);
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE title='Unscheduled review'")).rows[0].status, "In progress");
  const dropResponse = adminPage.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));
  await reviewCard.getByRole("combobox",{name:"Status for Unscheduled review"}).click();await adminPage.getByRole("option",{name:"Done",exact:true}).click();
  assert.equal((await dropResponse).status(), 200);
  await ready(adminPage);
  await adminPage.waitForFunction(() => document.querySelector('[aria-label="Status for Unscheduled review"]')?.innerText === "Done");
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE title='Unscheduled review'")).rows[0].status, "Done");
  const todoResponse = adminPage.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname.startsWith("/api/workspace/tasks/"));
  await reviewCard.getByRole("combobox",{name:"Status for Unscheduled review"}).click();await adminPage.getByRole("option",{name:"To do",exact:true}).click();
  assert.equal((await todoResponse).status(), 200);
  await ready(adminPage);
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE title='Unscheduled review'")).rows[0].status, "To do");
  await adminPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
  if (await adminPage.getByRole("button", { name: /^Filters/ }).getAttribute("aria-expanded") !== "true") await adminPage.getByRole("button", { name: /^Filters/ }).click();
  await adminPage.getByRole("combobox", { name: "Filter by deadline", exact: true }).selectOption("today");
  assert.equal(await adminPage.getByRole("region", { name: "Tasks table", exact: true }).locator("tbody tr").count(), 1);
  assert.match(await adminPage.getByRole("region", { name: "Tasks table", exact: true }).innerText(), /Unscheduled review/);
  await adminPage.getByRole("button", { name: /Clear filters/ }).click();
  await adminPage.getByRole("combobox", { name: "Filter by deadline", exact: true }).selectOption("overdue");
  assert.equal(await adminPage.getByRole("region", { name: "Tasks table", exact: true }).locator("tbody tr").count(), 1);
  assert.match(await adminPage.getByRole("region", { name: "Tasks table", exact: true }).innerText(), /Shared inspection/);
  await adminPage.getByRole("button", { name: /Clear filters/ }).click();
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  await adminPage.getByRole("button", { name: "Unscheduled review", exact: true }).click();
  dialog = adminPage.getByRole("dialog");
  assert.equal(await dialog.getByRole("button", { name: "Archive task", exact: true }).count(), 0);
  await dialog.getByRole("button", { name: "Close task editor", exact: true }).click();
  // Seed an archived record through the API to retain restore/history coverage.
  const archivedFixture = (await pool.query("SELECT id,version FROM tm_task WHERE title='Unscheduled review'")).rows[0];
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${archivedFixture.id}`, { headers: { Origin: origin }, data: { version: archivedFixture.version, archived: true } })).status(), 200);
  await adminPage.reload(); await ready(adminPage);
  assert.equal(await adminPage.getByRole("region",{name:"Tasks table",exact:true}).locator("tbody tr").filter({has:adminPage.locator("button[aria-label^='Edit ']")}).filter({ hasText: "Unscheduled review" }).count(), 0);
  await adminPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
  if (await adminPage.getByRole("button", { name: /^Filters/ }).getAttribute("aria-expanded") !== "true") await adminPage.getByRole("button", { name: /^Filters/ }).click();
  assert.equal(await adminPage.getByRole("button",{name:"Archived tasks",exact:true}).count(),0);
  assert.ok((await pool.query("SELECT archived_at FROM tm_task WHERE title='Unscheduled review'")).rows[0].archived_at);
  const archivedVersion=(await pool.query("SELECT version FROM tm_task WHERE id=$1",[archivedFixture.id])).rows[0].version;
  assert.equal((await adminPage.request.patch(`${origin}/api/workspace/tasks/${archivedFixture.id}`,{headers:{Origin:origin},data:{version:archivedVersion,archived:false}})).status(),200);
  await adminPage.reload();await ready(adminPage);await adminPage.getByRole("button",{name:"Unscheduled review",exact:true}).waitFor();
  const blockedArchiveList = await memberPage.request.get(`${origin}/api/workspace/tasks?archived=true`);
  assert.equal(blockedArchiveList.status(), 403);
  await adminPage.setViewportSize({ width: 1280, height: 900 });
  console.log("Deadline filters, absence of archive controls, preserved historical archive API and role restrictions: passed");

  const recoveryContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const recoveryPage = await recoveryContext.newPage();
  await recoveryPage.goto(`${origin}/forgot-password`);
  await recoveryPage.getByRole("status").filter({hasText:"currently unavailable"}).waitFor();
  assert.equal(await recoveryPage.locator('input[name="email"]').count(), 0);
  assert.ok(await recoveryPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await recoveryPage.screenshot({ animations: "disabled", path: ".artifacts/recovery-mobile.png", fullPage: true });
  await recoveryPage.goto(`${origin}/reset-password`);
  await recoveryPage.getByRole("alert").getByText("This link is invalid or expired.", { exact: false }).waitFor();
  const browserToken = randomBytes(24).toString("hex");
  await pool.query('INSERT INTO verification(id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES ($1,$2,$3,now()+interval \'30 minutes\',now(),now())', [browserToken, `reset-password:${browserToken}`, member.id]);
  await recoveryPage.goto(`${origin}/reset-password?token=${browserToken}`);
  const replacementPassword = randomBytes(24).toString("hex");
  await recoveryPage.locator('input[name="password"]').fill(replacementPassword);
  await recoveryPage.locator('input[name="confirmPassword"]').fill("different-password-value");
  await fieldPopup(recoveryPage.locator('input[name="confirmPassword"]'),()=>recoveryPage.getByRole("button",{name:"Save new password",exact:true}).click(),recoveryPage.locator("form"),/Passwords do not match/);
  assert.equal(await recoveryPage.locator('p[role="alert"]').count(),0);
  await recoveryPage.locator('input[name="confirmPassword"]').fill(replacementPassword);
  await recoveryPage.getByRole("button", { name: "Show password", exact: true }).click();
  assert.equal(await recoveryPage.locator('input[name="password"]').getAttribute("type"), "text");
  assert.equal(await recoveryPage.locator('input[name="confirmPassword"]').getAttribute("type"), "password");
  await recoveryPage.getByRole("button", { name: "Save new password", exact: true }).click();
  await recoveryPage.getByRole("status").getByText("Your password has been reset.", { exact: false }).waitFor();
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM session WHERE "userId"=$1', [member.id])).rows[0].count, 0);
  await recoveryPage.goto(`${origin}/reset-password?token=${browserToken}`);
  await recoveryPage.locator('input[name="password"]').fill(replacementPassword);
  await recoveryPage.locator('input[name="confirmPassword"]').fill(replacementPassword);
  await recoveryPage.getByRole("button", { name: "Save new password", exact: true }).click();
  await recoveryPage.getByRole("alert").waitFor();
  await memberContext.clearCookies();
  await memberPage.goto(`${origin}/sign-in`);
  await memberPage.locator('input[name="email"]').fill(member.email);
  await memberPage.locator('input[name="password"]').fill(replacementPassword);
  await memberPage.locator('button[type="submit"]').click(); await memberPage.waitForURL("**/tasks"); await ready(memberPage);
  await recoveryContext.close();
  console.log("Recovery setup state, invalid/replayed links, independent visibility controls, actual reset and new-password login: passed");
  await openTaskCreate(memberPage);
  const selfEditor = memberPage.getByRole("dialog", { name: "Create a task", exact: true });
  assert.equal(await selfEditor.locator('[name="assignee"]').count(), 0);
  assert.equal(await selfEditor.locator('[name="status"]').count(), 0);
  await selfEditor.getByLabel("Task name", { exact: true }).fill("Member self-created task");
  await selfEditor.getByRole("combobox", { name: "Priority", exact: true }).click();
  await memberPage.getByRole("option", { name: "Low", exact: true }).click();
  await selfEditor.getByRole("button", { name: "Create task", exact: true }).click();
  await selfEditor.waitFor({ state: "hidden" });
  const selfCreated = (await pool.query("SELECT * FROM tm_task WHERE title='Member self-created task'")).rows[0];
  assert.equal(selfCreated.assignee_id, member.id);
  assert.equal(selfCreated.created_by, member.id);
  assert.equal(selfCreated.status, "To do");
  assert.equal(selfCreated.priority, "Low");
  assert.equal(selfCreated.project_id, null);
  console.log("Member self-creation hides assignment and persists own task with To do status: passed");
  const checkboxToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const completionFixtureResponse = await adminPage.request.post(`${origin}/api/workspace/tasks`, { headers: { Origin: origin }, data: { title: "Completion checkbox test", assigneeId: member.id, allDayDate: checkboxToday, endDate: checkboxToday } });
  assert.equal(completionFixtureResponse.status(), 201);
  const completionFixture = await completionFixtureResponse.json();
  await memberPage.setViewportSize({ width: 1280, height: 900 });
  await memberPage.reload(); await ready(memberPage);
  await memberPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
  await memberPage.getByLabel("Task month", { exact: true }).fill(checkboxToday.slice(0, 7));
  const completeLabel = "Complete task Completion checkbox test", reopenLabel = "Reopen task Completion checkbox test";
  await memberPage.getByRole("checkbox", { name: completeLabel, exact: true }).click();
  await memberPage.getByRole("checkbox", { name: reopenLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1", [completionFixture.id])).rows[0].status, "Done");
  assert.equal(await memberPage.getByRole("dialog").count(), 0);
  await memberPage.getByRole("checkbox", { name: reopenLabel, exact: true }).click();
  await memberPage.getByRole("checkbox", { name: completeLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await memberPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Daily", exact: true }).click();
  await memberPage.getByLabel("Daily date", { exact: true }).fill(checkboxToday);
  await memberPage.getByRole("checkbox", { name: completeLabel, exact: true }).click();
  await memberPage.getByRole("checkbox", { name: reopenLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await memberPage.getByRole("checkbox", { name: reopenLabel, exact: true }).click();
  await memberPage.getByRole("checkbox", { name: completeLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await memberPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Calendar", exact: true }).click();
  await memberPage.getByLabel("Calendar month", { exact: true }).fill(checkboxToday.slice(0, 7));
  await memberPage.getByRole("region", { name: "Task calendar", exact: true }).getByRole("button", { name: `View tasks for ${checkboxToday}`, exact: true }).click();
  const checkboxDay = memberPage.getByRole("dialog").filter({ has: memberPage.getByRole("tablist", { name: "Day task view", exact: true }) });
  assert.equal(await checkboxDay.locator('input[type="date"]').count(), 0);
  await checkboxDay.getByRole("checkbox", { name: completeLabel, exact: true }).click();
  await checkboxDay.getByRole("checkbox", { name: reopenLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await checkboxDay.getByRole("tab", { name: "Timeline", exact: true }).click();
  await checkboxDay.getByRole("checkbox", { name: reopenLabel, exact: true }).click();
  await checkboxDay.getByRole("checkbox", { name: completeLabel, exact: true }).waitFor();
  await memberPage.waitForFunction(()=>!document.querySelector('input[aria-busy="true"]'));
  await checkboxDay.getByRole("button", { name: "Close day tasks", exact: true }).click();
  await adminPage.goto(`${origin}/tasks?view=calendar`);
  await adminPage.getByLabel("Calendar month", { exact: true }).fill(checkboxToday.slice(0, 7));
  const todayPool = adminPage.getByRole("region", { name: "Calendar tasks", exact: true });
  const todoCard = todayPool.locator("article").filter({ hasText: "Completion checkbox test" });
  await todoCard.dragTo(adminPage.getByRole("group", { name: `Calendar day ${checkboxToday}`, exact: true }));
  const todayMove = adminPage.getByRole("dialog", { name: "Reschedule task", exact: true });
  await todayMove.getByText("Status: To do → In progress", { exact: true }).waitFor();
  await todayMove.getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  await todayMove.waitFor({ state: "hidden" });
  assert.equal(await todayPool.getByRole("button", { name: "Completion checkbox test", exact: true }).count(), 0);
  const todayMovedRow = (await pool.query("SELECT status,all_day_date::text AS date FROM tm_task WHERE id=$1", [completionFixture.id])).rows[0];
  assert.equal(todayMovedRow.status, "In progress"); assert.equal(todayMovedRow.date, checkboxToday);
  const currentCalendar = adminPage.getByRole("region", { name: "Task calendar", exact: true });
  const startedEvent = currentCalendar.getByRole("button", { name: "Completion checkbox test", exact: true });
  await startedEvent.dragTo(todayPool);
  const returnMove = adminPage.getByRole("dialog", { name: "Reschedule task", exact: true });
  await returnMove.getByText("Return this task to To do and clear its schedule?", { exact: true }).waitFor();
  await returnMove.getByRole("button", { name: "Close rescheduling", exact: true }).click();
  assert.equal((await pool.query("SELECT status FROM tm_task WHERE id=$1", [completionFixture.id])).rows[0].status, "In progress");
  await startedEvent.dragTo(todayPool);
  await returnMove.getByRole("button", { name: "Confirm reschedule", exact: true }).click();
  await returnMove.waitFor({ state: "hidden" });
  await todayPool.getByRole("button", { name: "Completion checkbox test", exact: true }).waitFor();
  const returnedRow = (await pool.query("SELECT status,all_day_date,scheduled_start,scheduled_end,due_date FROM tm_task WHERE id=$1", [completionFixture.id])).rows[0];
  assert.equal(returnedRow.status, "To do"); assert.equal(returnedRow.all_day_date, null); assert.equal(returnedRow.scheduled_start, null); assert.equal(returnedRow.scheduled_end, null); assert.equal(returnedRow.due_date, null);
  console.log("Completion checkboxes across views, today's drag starts work, and drag-back cancellation/return to unscheduled To do: passed");
  // Exercise range creation and rich/color persistence through the real task API.
  await adminPage.getByLabel("Calendar month", { exact: true }).fill("2026-12");
  const rangeCalendar = adminPage.getByRole("region", { name: "Task calendar", exact: true });
  const startBox = await rangeCalendar.getByRole("group", { name: "Calendar day 2026-12-16", exact: true }).boundingBox();
  const endBox = await rangeCalendar.getByRole("group", { name: "Calendar day 2026-12-18", exact: true }).boundingBox();
  await adminPage.mouse.move(startBox.x + startBox.width / 2, startBox.y + 40); await adminPage.mouse.down();
  await adminPage.mouse.move(endBox.x + endBox.width / 2, endBox.y + 40, { steps: 12 }); await adminPage.mouse.up();
  const rangeEditor = adminPage.getByRole("dialog", { name: "Create a task", exact: true });
  assert.equal(await rangeEditor.locator('[name="date"]').inputValue(), "2026-12-16");
  assert.equal(await rangeEditor.locator('[name="endDate"]').inputValue(), "2026-12-18");
  await rangeEditor.getByLabel("Task name", { exact: true }).fill("Rich color range verification");
  await rangeEditor.getByRole("textbox", { name: "Description", exact: true }).fill("Important description");
  await rangeEditor.getByRole("textbox", { name: "Description", exact: true }).press("ControlOrMeta+a");
  await rangeEditor.getByRole("button", { name: "Bold", exact: true }).click();
  await rangeEditor.getByRole("button", { name: "Task color", exact: true }).click(); await adminPage.getByRole("button", { name: "Purple", exact: true }).click();
  await rangeEditor.getByRole("button", { name: "Create task", exact: true }).click(); await rangeEditor.waitFor({ state: "hidden" });
  const richRow = (await pool.query("SELECT color,description,description_doc,all_day_date::text AS start,due_date::text AS finish FROM tm_task WHERE title='Rich color range verification'")).rows[0];
  assert.equal(richRow.color,"purple");assert.equal(richRow.description,"Important description");assert.equal(richRow.start,"2026-12-16");assert.equal(richRow.finish,"2026-12-18");assert.ok(richRow.description_doc.content[0].content[0].marks.some(mark=>mark.type==="bold"));
  await adminPage.reload();await adminPage.getByLabel("Calendar month",{exact:true}).fill("2026-12");
  await adminPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:"Rich color range verification",exact:true}).click();
  const richDetails=adminPage.getByRole("dialog",{name:"Task details",exact:true});await richDetails.locator(".tiptap strong").filter({hasText:"Important description"}).waitFor();await richDetails.getByRole("button",{name:"Close task editor",exact:true}).click();
  await memberPage.goto(`${origin}/account`);
  const birthdayForm=memberPage.getByRole("region",{name:"Birthday settings",exact:true});
  await birthdayForm.getByLabel("Month",{exact:true}).selectOption(String(Number(checkboxToday.slice(5,7))));
  await birthdayForm.getByLabel("Day",{exact:true}).selectOption(String(Number(checkboxToday.slice(8,10))));
  await birthdayForm.getByRole("checkbox",{name:"Show on company calendars",exact:true}).check();
  await birthdayForm.getByRole("button",{name:"Save birthday",exact:true}).click();await birthdayForm.getByText("Birthday saved.",{exact:true}).waitFor();
  const profile=await (await memberPage.request.get(`${origin}/api/account/profile`)).json();assert.equal(profile.birthday_day,Number(checkboxToday.slice(8,10)));assert.equal("birthday_year" in profile,false);
  assert.equal((await memberPage.request.patch(`${origin}/api/account/profile`,{headers:{Origin:origin},data:{birthdayMonth:1,birthdayDay:1,shareBirthday:true,version:profile.version,userId:admin.id}})).status(),400);
  await memberPage.goto(`${origin}/tasks?view=calendar`);await memberPage.getByLabel("Calendar month",{exact:true}).fill(checkboxToday.slice(0,7));
  const birthdayButton=memberPage.getByRole("region",{name:"Task calendar",exact:true}).getByRole("button",{name:`Birthdays for ${checkboxToday}: Seed Member`,exact:true});await birthdayButton.click();
  const birthdayDetails=memberPage.getByRole("dialog",{name:"Birthdays",exact:true});await birthdayDetails.getByText("Seed Member",{exact:true}).waitFor();await birthdayDetails.getByRole("button",{name:"Close birthdays",exact:true}).click();
  await memberPage.goto(`${origin}/account`);await memberPage.getByRole("checkbox",{name:"Show on company calendars",exact:true}).uncheck();await memberPage.getByRole("button",{name:"Save birthday",exact:true}).click();await memberPage.getByText("Birthday saved.",{exact:true}).waitFor();
  await memberPage.goto(`${origin}/tasks?view=calendar`);await memberPage.getByLabel("Calendar month",{exact:true}).fill(checkboxToday.slice(0,7));assert.equal(await memberPage.getByRole("button",{name:`Birthdays for ${checkboxToday}: Seed Member`,exact:true}).count(),0);
  console.log("Real range creation, rich notes/color reload persistence, own birthday settings, sharing toggle and profile ownership enforcement: passed");


  await adminPage.goto(`${origin}/admin/projects`); await ready(adminPage);
  await changeTheme(adminPage,"dark");
  await adminPage.setViewportSize({ width: 390, height: 844 }); await adminPage.reload(); await ready(adminPage);
  assert.ok(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await adminPage.locator(".workspace-app").getAttribute("data-theme"), "dark");
  await adminPage.goto(`${origin}/admin/users`); await ready(adminPage);
  const memberRow = adminPage.getByRole("row").filter({ hasText: "Seed Member" });
  await memberRow.getByRole("button", { name: "Deactivate Seed Member", exact: true }).click();
  const deactivateDialog = adminPage.getByRole("dialog", { name: "Deactivate member", exact: true });
  await deactivateDialog.getByRole("button", { name: /^Close / }).click();
  assert.equal((await pool.query("SELECT active FROM tm_membership WHERE user_id=$1", [member.id])).rows[0].active, true);
  await memberRow.getByRole("button", { name: "Deactivate Seed Member", exact: true }).click();
  await deactivateDialog.getByRole("button", { name: "Confirm deactivation", exact: true }).click();
  await deactivateDialog.waitFor({ state: "hidden" });
  await adminPage.getByText("Member deactivated; sessions revoked.", { exact: true }).waitFor();
  await memberPage.goto(`${origin}/tasks`); await memberPage.waitForURL("**/sign-in");
  assert.equal((await pool.query("SELECT assignee_id FROM tm_task WHERE id=$1", [persisted.id])).rows[0].assignee_id, member.id);
  await adminPage.goto(`${origin}/preview`);
  await openTaskCreate(adminPage);
  dialog = adminPage.getByRole("dialog"); await dialog.locator('input[name="title"]').fill("Public demonstration");
  await dialog.getByRole("button", { name: "Create task", exact: true }).click(); await dialog.waitFor({ state: "hidden" });
  await adminPage.reload({ waitUntil: "networkidle" }); await adminPage.getByRole("region",{name:"Tasks table",exact:true}).getByText("Public demonstration", { exact: true }).first().waitFor();
  assert.match(await adminPage.locator("body").innerText(), /Public demonstration/);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM tm_task WHERE title='Public demonstration'")).rows[0].count, 0);
  await adminPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Calendar", exact: true }).click();
  await adminPage.getByRole("button", { name: "Month", exact: true }).click();
  await adminPage.getByRole("region", { name: "Task calendar", exact: true }).getByRole("button", { name: /Public demonstration/ }).click();
  const previewEventDialog = adminPage.getByRole("dialog", { name: "Task details", exact: true });
  assert.equal(await previewEventDialog.locator('input[name="title"]').inputValue(), "Public demonstration");
  await previewEventDialog.getByRole("button", { name: /^Close / }).click();
  console.log("Calendar events open the correct task without changing records: passed");
  await adminPage.goto(`${origin}/tasks`); await ready(adminPage);
  assert.ok(!(await adminPage.locator("body").innerText()).includes("Public demonstration"));
  assert.deepEqual(errors, []);
  console.log("Project rename, mobile containment, deactivation and session revocation: passed");
  console.log("Public preview persistence stays separate from authenticated company records: passed");
  const publicContext=await browser.newContext({viewport:{width:1440,height:900}});
  const publicPage=await publicContext.newPage();
  publicPage.on("pageerror",cause=>errors.push(cause.message));
  const publicUiWrites = [];
  const trackPublicWrites = request => { if (new URL(request.url()).pathname.startsWith("/api/") && !["GET", "HEAD"].includes(request.method())) publicUiWrites.push(request.url()); };
  publicPage.on("request", trackPublicWrites);
  for(const path of ["/","/sign-in","/sign-up","/verify-email","/forgot-password","/reset-password","/invite","/preview"]){
    await publicPage.goto(`${origin}${path}`,{waitUntil:"networkidle"});
    for(const theme of ["light","dark"]){
      const target=theme==="dark"?"Switch to dark mode":"Switch to light mode";
      const toggle=publicPage.getByRole("button",{name:target,exact:true});
      if(await toggle.count())await toggle.click();
      await publicPage.waitForFunction(value=>document.documentElement.dataset.theme===value,theme);
      for(const width of [1440,390]){
        await publicPage.setViewportSize({width,height:900});
        assert.ok(await publicPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${path} ${theme} ${width} must fit`);
        if (path === "/") {
          assert.equal(await publicPage.evaluate(() => getComputedStyle(document.querySelector(".marketing-page")).getPropertyValue("--muted").trim() === getComputedStyle(document.documentElement).getPropertyValue("--muted").trim()), true, "Marketing must inherit shared semantic tokens");
          const controls = publicPage.getByRole("group", { name: "Explore product views", exact: true });
          for (const [label, selector] of [["Table", ".product-demo-table"], ["Calendar", ".product-demo-calendar"], ["Daily report", ".product-demo-report"]]) {
            const control = controls.getByRole("button", { name: label, exact: true });
            await control.click();
            await publicPage.locator(selector).waitFor();
            assert.equal(await control.getAttribute("aria-pressed"), "true");
            assert.equal(await control.evaluate(el => el.offsetHeight), 36);
            await publicPage.locator("#product-preview").screenshot({ path: `.artifacts/public-preview-${label.replaceAll(" ", "-")}-${theme}-${width}.png`, animations: "disabled" });
          }
          await controls.getByRole("button", { name: "Table", exact: true }).click();
          const question = publicPage.getByRole("button", { name: "Who is Task Manager for?", exact: true });
          const nextQuestion = publicPage.getByRole("button", { name: "Can I switch between different task views?", exact: true });
          await question.click();
          assert.equal(await question.getAttribute("aria-expanded"), "true");
          await publicPage.keyboard.press("ArrowDown");
          assert.equal(await nextQuestion.evaluate(el => el === document.activeElement), true);
          await publicPage.keyboard.press("Enter");
          assert.equal(await nextQuestion.getAttribute("aria-expanded"), "true");
          assert.equal(await question.getAttribute("aria-expanded"), "true");
          await publicPage.locator("#questions").screenshot({ path: `.artifacts/public-faq-${theme}-${width}.png`, animations: "disabled" });
          await question.click(); await nextQuestion.click();
          await publicPage.evaluate(() => window.scrollTo(0, 0));
        }
        if(path==="/preview")assert.equal(await publicPage.getByText(width < 640 ? "Demo data stays in this browser." : "Demo", {exact:true}).isVisible(),true);
        if(["/","/preview","/sign-up","/verify-email"].includes(path))await publicPage.screenshot({ animations: "disabled",path:`.artifacts/ui-public-${path==="/"?"home":path.slice(1)}-${theme}-${width}.png`,fullPage:false});
      }
    }
    if(["/verify-email","/forgot-password"].includes(path)){
      assert.equal(await publicPage.locator('input[name="email"]').count(),0);
      assert.ok(!(await publicPage.locator("body").innerText()).includes("Enter your account email"));
      await publicPage.getByRole("status").filter({hasText:"currently unavailable"}).waitFor();
    }
    if(path==="/preview"){
      await publicPage.getByRole("group", { name: "Task view", exact: true }).getByRole("button", { name: "Table", exact: true }).click();
      assert.equal(await publicPage.locator(".global-search kbd").count(),0);
      await publicPage.keyboard.press("Control+k");
      assert.equal(await publicPage.getByRole("textbox",{name:"Search tasks",exact:true}).evaluate(el=>el===document.activeElement),true);
    }
  }
  publicPage.off("request", trackPublicWrites);
  assert.deepEqual(publicUiWrites, [], "Public UI audit must not submit API writes");
  console.log("Public preview controls, FAQ keyboard navigation, shared tokens, and both themes/sizes: passed without API writes");
  await publicPage.goto(`${origin}/sign-in?verified=1&error=TOKEN_EXPIRED`);
  await publicPage.getByRole("alert").getByText("This verification link is invalid or expired.",{exact:false}).waitFor();
  assert.equal(await publicPage.getByRole("status").count(),0);
  await publicPage.goto(`${origin}/sign-up`);
  await publicPage.getByRole("heading",{name:"Create your account",exact:true}).waitFor();
  await fieldPopup(publicPage.locator('input[name="companyCode"]:visible'),()=>publicPage.getByRole("button",{name:"Create account",exact:true}).click(),publicPage.locator("form:visible"));
  assert.equal(await publicPage.locator('p[role="alert"]').count(),0);
  const google=publicPage.getByRole("button",{name:"Continue with Google",exact:true});
  if(await google.count() && await google.isEnabled()) await fieldPopup(publicPage.locator('input[name="companyCode"]:visible'),()=>google.click(),publicPage.locator("form:visible"),/company code/);
  await publicPage.locator('input[name="companyCode"]').fill("smoke-company");
  await publicPage.locator('input[name="name"]').fill("New Company User");
  await publicPage.locator('input[name="email"]').fill("onboarding@example.test");
  await publicPage.locator('input[name="password"]').fill(password);
  await publicPage.locator('input[name="confirmPassword"]').fill("different-password-value");
  await fieldPopup(publicPage.locator('input[name="confirmPassword"]'),()=>publicPage.getByRole("button",{name:"Create account",exact:true}).click(),publicPage.locator("form:visible"),/Passwords do not match/);
  assert.equal(await publicPage.locator('p[role="alert"]').count(),0);
  await publicPage.locator('input[name="confirmPassword"]').fill(password);
  await publicPage.getByRole("button",{name:"Create account",exact:true}).click();
  await publicPage.waitForURL(url => url.pathname === "/join-company");
  await publicPage.getByRole("status").filter({hasText:"Access requested"}).waitFor();
  await publicPage.getByRole("link",{name:"Verify email",exact:true}).waitFor();
  assert.equal(await publicPage.getByRole("button",{name:"Create company",exact:true}).count(),0);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM tm_join_request r JOIN \"user\" u ON u.id=r.user_id WHERE lower(u.email)='onboarding@example.test'")).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM tm_workspace")).rows[0].count,1);
  await publicContext.close();
  assert.deepEqual(errors,[]);
  console.log("Public/account pages fit both themes and sizes; verification states, signup next step and search shortcut: passed");
  console.log("Field popups focus required/whitespace/password/schedule fields without layout changes across signup, recovery, settings, project and task forms: passed");
  console.log("Isolated full-stack workspace smoke passed. No production accounts or data changed.");
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; }
  if (pool) await pool.end();
  await socket.stop(); await db.close();
}
