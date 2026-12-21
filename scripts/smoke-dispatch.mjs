import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";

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
try {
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
    BETTER_AUTH_SECRET: randomBytes(32).toString("base64url"),
    BETTER_AUTH_URL: origin,
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    RESEND_API_KEY: "",
    AUTH_EMAIL_FROM: "",
    WORKSPACE_ID: "smoke-company",
    ADMIN_USER_IDS: "",
  });
  const { betterAuth } = await import("better-auth");
  const { getMigrations } = await import("better-auth/db/migration");
  const { authOptions, pool: authPool } = await import("../lib/auth-options.mjs");
  pool = authPool;
  await (await getMigrations(authOptions)).runMigrations();
  await migrateWorkspace(pool, true);
  const auth = betterAuth({
    ...authOptions,
    emailAndPassword: { ...authOptions.emailAndPassword, autoSignIn: false },
    logger: { disabled: true },
  });
  const password = randomBytes(24).toString("base64url");
  const admin = (
    await auth.api.signUpEmail({ body: { name: "Seed Admin", email: "admin@example.test", password } })
  ).user;
  await bootstrapWorkspace(pool, admin.id, "smoke-company");
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1', [admin.id]);
  child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      env: { ...process.env, NODE_ENV: "production" },
      windowsHide: true,
      stdio: "inherit",
    },
  );
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(origin + "/api/auth/get-session")).ok) break;
    } catch {}
    if (i > 100) throw new Error("App did not start. Build first.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: "msedge", headless: true });

  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const login = await ctx.request.post(origin + "/api/auth/sign-in/email", {
    headers: { Origin: origin },
    data: { email: admin.email, password },
  });
  assert.equal(login.status(), 200);

  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);

  page.on("pageerror", (e) => console.error(e.message));
  page.on("response", async (r) => {
    if (r.status() >= 400 && r.url().includes("api/workspace"))
      console.log(r.url(), r.status(), (await r.text()).slice(0, 160));
  });
  const btn = (name) => page.getByRole("button", { name, exact: true }).first(),
    field = (name) => page.getByLabel(name, { exact: true }).first();
  async function width() {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  try {
    await page.goto(origin + "/admin/directory");
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => localStorage.setItem("coliconstruct-theme", value), theme);
      for (const path of ["/admin/availability", "/admin/directory"]) {
        await page.goto(origin + path);
        await page.locator('[data-slot="tabs-list"][data-variant="brand"]').waitFor();
        for (const w of [1280, 320, 390]) {
          await page.setViewportSize({ width: w, height: 800 });
          await width();
          assert.ok(
            await page.locator(".workspace-topbar h1").evaluate((el) => el.scrollWidth <= el.clientWidth),
          );
          assert.ok(await page.getByRole("tablist").evaluate((el) => el.scrollWidth <= el.clientWidth));
        }
      }
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await btn("Add worker").click();
    await field("Name").fill("Alex");
    assert.equal(await page.getByRole("switch", { name: "Active" }).count(), 0);
    await field("Position").fill("Field Tech");
    await field("Skills").fill("Welding\nRepairs");
    assert.equal(await field("Skills").evaluate((node) => node.tagName), "TEXTAREA");
    await page.getByRole("switch", { name: "Can drive" }).click();
    await btn("Save").click();
    await btn("Edit Alex").waitFor();
    await width();
    await btn("Add worker").click();
    await field("Name").fill("Jamie");
    assert.deepEqual(
      await field("Position").evaluate((node) => Array.from(node.list.options, (o) => o.value)),
      ["Field Tech"],
    );
    await field("Position").fill("FIELD   tech");
    await page.getByRole("switch", { name: "Can drive" }).click();
    await btn("Save").click();
    await btn("Edit Jamie").click();
    assert.equal(await field("Position").inputValue(), "Field Tech");
    assert.equal(await page.getByRole("switch", { name: "Active" }).getAttribute("aria-checked"), "true");
    assert.equal(await field("Position").evaluate((node) => node.list.options.length), 1);
    await btn("Save").click();
    await btn("Edit Jamie").waitFor();
    await page.getByRole("tab", { name: "Vehicles" }).click();
    await btn("Add vehicle").click();
    await field("Name").fill("Van");
    await field("Vehicle type").fill("Service Van");
    await field("Plate number").fill("AAA 123");
    await btn("Save").click();
    await btn("Edit Van").waitFor();
    await btn("Add vehicle").click();
    assert.deepEqual(
      await field("Vehicle type").evaluate((node) => Array.from(node.list.options, (o) => o.value)),
      ["Service Van"],
    );
    await field("Vehicle type").fill("SERVICE VAN");
    await field("Name").fill("Van B");
    await field("Plate number").fill("CCC 456");
    await btn("Save").click();
    await btn("Edit Van B").click();
    assert.equal(await field("Vehicle type").inputValue(), "Service Van");
    await btn("Save").click();
    await btn("Edit Van B").waitFor();
    await page.getByRole("tab", { name: "Clients" }).click();
    await btn("Add client").click();
    await field("Name").fill("Client A");
    await field("Site address").fill("Makati");
    await field("Contact person").fill("Lee");
    await btn("Save").click();
    await btn("Edit Client A").waitFor();
    console.log("Directory passed");
    await page.goto(origin + "/admin/availability");
    await btn("Block time for Alex").waitFor();
    await width();
    await btn("Block time for Alex").click();
    await btn("Block time").click();
    await btn("Release Leave for Alex").waitFor();
    await page.getByRole("tab", { name: "Drivers" }).click();
    await page.getByRole("switch", { name: "Available only" }).click();
    assert.equal(await btn("Block time for Alex").count(), 0);
    assert.equal(await btn("Block time for Van").count(), 0);
    await btn("Block time for Jamie").waitFor();
    await page.getByRole("switch", { name: "Available only" }).click();
    await page.getByRole("tab", { name: "All", exact: true }).click();
    page.once("dialog", (d) => d.accept());
    await btn("Release Leave for Alex").click();
    await btn("Release Leave for Alex").waitFor({ state: "hidden" });
    await page.locator("section [data-create=Task]:visible").last().click();
    await field("Task name").fill("Job A");
    await field("Repeat").selectOption("daily");
    const footer = page.locator("[data-slot=dialog-footer-host]").last();
    const height = await footer.evaluate((node) => node.offsetHeight);
    await field("Dispatch details").check();
    await page.getByText(/workers and .*vehicles available/).waitFor();
    assert.equal(await footer.evaluate((node) => node.offsetHeight), height);
    await field("Client").selectOption({ index: 1 });
    assert.equal(await field("Site address").inputValue(), "Makati");
    await field("Add worker").selectOption({ index: 1 });
    await field("Role for Alex").fill("Lead");
    await field("Driver").selectOption({ index: 1 });
    await field("Vehicle").selectOption({ index: 1 });
    await field("Departure").fill("08:15");
    await field("Expected arrival").fill("09:30");
    await field("Expected finish").fill("16:00");
    await width();
    await btn("Create task").click();
    await btn("Edit Job A").waitFor();
    console.log("Booking passed");
    assert.equal((await pool.query("select count(*) from tm_booking")).rows[0].count, "4");
    await width();
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
    await btn("Copy deployment sheet").click();
    await page.getByText("Deployment sheet copied.").waitFor();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Alex - Lead/);
    await page.setViewportSize({ width: 1280, height: 850 });
    await page.reload();
    await btn("Edit Job A").waitFor();
    await ctx.addInitScript(() => {
      window.print = () => {
        window.printRequested = true;
      };
    });
    const [popup] = await Promise.all([page.waitForEvent("popup"), btn("Print deployment sheet").click()]);
    await popup.waitForFunction(() => window.printRequested);
    assert.match(await popup.locator("body").innerText(), /Alex - Lead/);
    await popup.close();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      btn("Download deployment PDF").click(),
    ]);
    assert.equal(await download.failure(), null);
    await btn("Edit Job A").click();
    await field("Role for Alex").waitFor();
    assert.equal(await field("Role for Alex").inputValue(), "Lead");
    await btn("Duplicate task").click();
    await field("Role for Alex").waitFor();
    assert.equal(await field("Role for Alex").inputValue(), "Lead");
    await field("Start time").fill("08:00");
    await page.locator('input[name="endTime"]').fill("12:00");
    await page.getByText(/Available replacements include Jamie/).waitFor();
    console.log("PDF, edit, duplicate and conflict suggestions passed");
  } catch (e) {
    console.log((await page.locator("body").innerText()).slice(-900));
    throw e;
  }
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
  if (pool) await pool.end();
  await socket.stop();
  await db.close();
}
