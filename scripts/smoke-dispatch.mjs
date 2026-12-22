import { pickTaskDates } from "./pick-task-dates.mjs";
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
    await page.waitForURL(origin + "/admin/availability");
    for (const theme of ["dark", "light"]) {
      await page.evaluate((value) => localStorage.setItem("coliconstruct-theme", value), theme);
      for (const path of ["/admin/clients", "/admin/availability"]) {
        await page.goto(origin + path);
        await page.getByRole("searchbox").last().waitFor();
        for (const w of [1280, 320, 390]) {
          await page.setViewportSize({ width: w, height: 800 });
          await page.evaluate(() =>
            document.fonts.ready.then(
              () =>
                new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
                ),
            ),
          );
          await width();
          assert.ok(
            await page.locator(".workspace-topbar h1").evaluate((el) => el.scrollWidth <= el.clientWidth),
          );
          if (path.endsWith("/availability"))
            await page.waitForFunction(() => {
              const el = document.querySelector('[role="tablist"]');
              return el && el.scrollWidth <= el.clientWidth;
            });
        }
      }
    }
    await page.setViewportSize({ width: 360, height: 800 });
    await btn("Add worker").click();
    const marked = (control) => control.evaluate(el => {
      const star = el.labels?.[0]?.querySelector('[data-slot="required-mark"]');
      return !!star && star.offsetWidth > 0 && getComputedStyle(star, "::after").content.includes("*");
    });
    await field("Name").fill("Alex");
    assert.ok(await marked(field("Name")));
    assert.equal(await marked(field("Position")), false);
    const memberPicker = page.getByRole("button", { name: "Linked member", exact: true });
    assert.equal(await memberPicker.evaluate((el) => !!el.closest('[data-slot="dialog-footer-host"]')), true);
    await memberPicker.click();
    await field("Search members").fill("Seed");
    await btn("Seed Admin").click();
    assert.equal(await page.getByRole("switch", { name: "Active" }).count(), 0);
    await field("Position").fill("Field Tech");
    const skills = page.getByRole("textbox",{name:"Skills",exact:true});
    await skills.click();
    await page.keyboard.press("Control+b");
    await page.keyboard.type("Welding");
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Repairs");
    await page.getByRole("switch", { name: "Can drive" }).click();
    await btn("Save").click();
    await btn("Edit Alex").waitFor();
    await page.setViewportSize({ width: 1280, height: 850 });
    const toggle = page.getByRole("switch", { name: "Available only" });
    const tabBox = await page.getByRole("tablist").boundingBox(),
      toggleBox = await toggle.boundingBox();
    assert.ok(
      toggleBox.x > tabBox.x + tabBox.width &&
        toggleBox.y >= tabBox.y &&
        toggleBox.y <= tabBox.y + tabBox.height,
    );
    const search = await page.getByRole("searchbox", { name: "Search resources" }).boundingBox();
    const showInactive = await page.getByRole("switch", { name: "Show inactive" }).boundingBox();
    assert.ok(showInactive.x < toggleBox.x && showInactive.y === toggleBox.y);
    assert.ok(search.y > showInactive.y && search.y < (await btn("Add worker").boundingBox()).y);
    assert.ok(await page.locator("strong").filter({hasText:"Welding"}).count());
    await page.getByRole("searchbox", { name: "Search resources" }).fill("Repairs");
    await btn("Edit Alex").waitFor();
    await page.getByRole("searchbox", { name: "Search resources" }).fill("");

    await page.setViewportSize({ width: 360, height: 800 });
    assert.equal(
      (await pool.query("SELECT details->>'member' AS member FROM tm_resource WHERE name='Alex'")).rows[0]
        .member,
      admin.id,
    );
    assert.equal(await page.locator('[data-create="Task"]').count(), 0);
    await page.getByRole("table", { name: "Manpower and vehicle availability" }).waitFor();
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
    assert.ok(await marked(field("Plate number")));
    await field("Vehicle type").fill("Service Van");
    await field("Plate number").pressSequentially("aaa123");
    assert.equal(await field("Plate number").inputValue(), "AAA 123");
    await btn("Save").click();
    await btn("Edit Van").waitFor();
    await btn("Add vehicle").click();
    assert.deepEqual(
      await field("Vehicle type").evaluate((node) => Array.from(node.list.options, (o) => o.value)),
      ["Service Van"],
    );
    await field("Vehicle type").fill("SERVICE VAN");
    await field("Name").fill("Van B");
    await field("Plate number").fill("ccc-4567");
    assert.equal(await field("Plate number").inputValue(), "CCC 4567");
    await btn("Save").click();
    await btn("Edit Van B").click();
    assert.equal(await field("Vehicle type").inputValue(), "Service Van");
    await btn("Save").click();
    await btn("Edit Van B").click();
    await page.getByRole("switch", { name: "Active", exact: true }).click();
    await btn("Save").click();
    await btn("Edit Van B").waitFor({ state: "hidden" });
    await page.getByRole("switch", { name: "Show inactive" }).click();
    await btn("Edit Van B").waitFor();
    assert.ok(await btn("Block time for Van B").isDisabled());
    await btn("Edit Van B").click();
    await page.getByRole("switch", { name: "Active", exact: true }).click();
    await btn("Save").click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.getByRole("tab", { name: "Drivers" }).click();
    await btn("Add worker").click();
    await field("Name").fill("Terry");
    await btn("Save").click();
    await btn("Edit Terry").waitFor();
    await page.goto(origin + "/admin/clients");
    await btn("Add client").click();
    await field("Name").fill("Address pending");
    await btn("Save").click();
    await btn("Edit Address pending").click();
    await field("Site address").fill("Warehouse\nUnit 3");
    await field("Phone number").fill("(02) 8123 4567 ext. 8");
    assert.equal(await field("Phone number").inputValue(), "(02) 8123 4567 ext. 8");
    await btn("Save").click();
    await btn("Edit Address pending").waitFor();
    await btn("Add client").click();
    await field("Name").fill("Client A");
    assert.equal(await btn("Add site").count(), 0);
    assert.equal(await field("Site address").evaluate(el=>el.tagName),"TEXTAREA");
    await field("Site address").fill("Building A\nMakati");
    await field("Contact person").fill("Lee");
    await field("Phone number").pressSequentially("09171234567");
    assert.equal(await field("Phone number").inputValue(),"0917 123 4567");
    await width();
    await page.screenshot({path:".artifacts/client-phone.png"});
    await field("Phone number").fill("+639171234567");
    assert.equal(await field("Phone number").inputValue(),"+63 917 123 4567");
    await btn("Save").click();
    await btn("Edit Client A").waitFor();
    await field("Search clients").fill("09171234567");
    await btn("Edit Client A").click();
    assert.equal(await field("Site address").inputValue(),"Building A\nMakati");
    await field("Site address").fill("Makati");
    await btn("Save").click();
    await btn("Edit Client A").waitFor();
    // Simulate a legacy record in the isolated test database.
    await pool.query("UPDATE tm_resource SET details=jsonb_set(details,'{sites}',(details->'sites') || $1::jsonb) WHERE name='Client A'",[JSON.stringify([{site:"Pasig",contact:"",phone:""}])]);
    await page.reload();
    await btn("Edit Client A").click();
    assert.equal(await page.getByLabel("Site address",{exact:true}).count(),2);
    await btn("Save").click();
    await btn("Edit Client A").waitFor();
    await pool.query("INSERT INTO tm_resource(workspace_id,id,kind,name,details) SELECT workspace_id,gen_random_uuid(),kind,name,$1 FROM tm_resource WHERE name='Client A'", [JSON.stringify({sites:[{site:"Cebu",contact:"",phone:""}],notes:""})]);
    await page.goto(origin + "/admin/projects");
    await page.locator("[data-project-create]").click();
    await field("Project name").fill("Site test");
    assert.ok(await marked(field("Project name")));
    await btn("Client").click();
    await btn("Client A · Cebu").waitFor();
    await btn("Client A · Makati").click();
    const projectInfo = page.getByRole("list",{name:"Client details"});
    assert.match(await projectInfo.innerText(), /Lee/);
    assert.equal(await btn("Saved site").innerText(), "Makati");
    await btn("Saved site").click();
    await btn("Pasig").click();
    assert.equal(await btn("Saved site").innerText(), "Pasig");
    await field("Project start").fill("2027-01-01");
    await field("Target finish").fill("2027-01-15");
    await btn("Save project").click();
    await page.getByText("Site test", { exact: true }).waitFor();
    await page.getByText("2027-01-01 – 2027-01-15", { exact: false }).first().waitFor();
    await width();
    await page.getByText("Site test", { exact: true }).click();
    await page.getByRole("button", { name: "Gantt", exact: true }).waitFor();
    assert.equal(await page.locator("dl").filter({ hasText: "Project dates" }).count(), 0);
    assert.equal(
      (await pool.query("SELECT site_address FROM tm_project WHERE name='Site test'")).rows[0].site_address,
      "Pasig",
    );
    assert.equal((await pool.query("SELECT c.name FROM tm_project p JOIN tm_resource c ON p.client_id=c.id WHERE p.name='Site test'")).rows[0].name,"Client A");
    await pool.query("UPDATE tm_resource SET name='Renamed client' WHERE details->'sites'->0->>'site'='Makati'");
    console.log("Clients, project picker and badges passed");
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
    await page.goto(origin + "/tasks?view=table");
    await btn("Add task").click();
    const dateButton = btn("Date range");
    const original = await page.locator('input[name="date"]').inputValue();
    const editor = page.getByRole("dialog",{name:"Create a task",exact:true});
    assert.ok(await marked(field("Task name")));
    assert.equal(await marked(dateButton), false);
    await field("Dispatch").check();
    for (const control of [dateButton, field("Start time"), page.locator('input[name="endTime"]')]) {
      assert.ok(await marked(control));
    }
    await field("Dispatch").uncheck();
    assert.equal(await marked(dateButton), false);
    await pickTaskDates(editor,"","2000-01-02");
    assert.equal(await editor.locator('[name="date"]').inputValue(),"");
    assert.equal(await editor.locator('[name="endDate"]').inputValue(),"2000-01-02");
    await pickTaskDates(editor,"");
    await pickTaskDates(editor, original);
    await dateButton.click();
    const day = value => page.locator('[data-day="'+value+'"] button');
    const firstPick = day(original.slice(0,8)+"02");
    await firstPick.click();
    const fill = node => getComputedStyle(node).backgroundColor;
    const applyColor = await btn("Use this day").evaluate(fill);
    assert.equal(await firstPick.evaluate(fill), applyColor);
    await page.mouse.move(0,0);
    assert.equal(await firstPick.evaluate(fill), applyColor);
    assert.notEqual(await day(original.slice(0,8)+"03").evaluate(fill), applyColor);
    await day(original.slice(0,8)+"04").click();
    assert.equal(await page.locator('input[name="endDate"]').inputValue(), original.slice(0,8)+"04");
    await field("Dispatch").check();
    await field("Start time").fill("08:00");
    await page.locator('input[name="endTime"]').fill("17:00");
    await page.getByText("Dispatch must start and end on the same day.").waitFor();
    for (const group of ["workers","drivers","vehicles"]) assert.ok(await btn("Choose " + group).isDisabled());
    await field("Dispatch").uncheck();
    await dateButton.click();
    await day(original).click();
    await btn("Use this day").click();
    assert.equal(await page.locator('input[name="endDate"]').inputValue(), original);
    await field("Start time").fill("08:00");
    await page.locator('input[name="endTime"]').fill("17:00");
    await field("Task name").fill("Job A");
    await btn("Project").click();
    await page
      .getByRole("dialog", { name: "Choose a project" })
      .getByRole("button", { name: "Site test", exact: true })
      .click();
    const settings = btn("Additional settings");
    assert.ok(
      await settings.evaluate(
        (el) =>
          el.closest('[data-slot="dialog-header"]') &&
          el.nextElementSibling?.getAttribute("aria-label") === "Close task editor",
      ),
    );
    await settings.click();
    await field("Repeatable").selectOption("daily");
    await btn("Apply").click();
    const footer = page.locator("[data-slot=dialog-footer-host]").last();
    const height = await footer.evaluate((node) => node.offsetHeight);
    await field("Dispatch").check();
    await page.getByText(/workers and .*vehicles available/).waitFor();
    assert.equal(await footer.evaluate((node) => node.offsetHeight), height);
    assert.equal(await btn("Client").innerText(), "Renamed client");
    const info = page.getByRole("list", { name: "Client details" });
    assert.match(await info.innerText(), /Pasig/);
    await btn("Saved site").click();
    await btn("Makati").click();
    assert.match(await info.innerText(), /Lee/);
    await btn("Client").click();
    await field("Search clients").fill("Renamed client");
    await btn("Renamed client").click();
    assert.match(await info.innerText(), /Makati/);
    assert.equal(await field("Client name").count(), 0);
    await btn("Add client").click();
    const addClient = page.getByRole("dialog", { name: "Add client", exact: true });
    for (const [label, value] of [
      ["Name", "Client B"],
      ["Site address", "Manila"],
      ["Contact person", "Kim"],
      ["Phone number", "555 1234"],
    ]) {
      await addClient.getByLabel(label, { exact: true }).fill(value);
    }
    await addClient.getByRole("button", { name: "Save", exact: true }).click();
    await addClient.waitFor({ state: "hidden" });
    assert.equal(await field("Task name").inputValue(), "Job A");
    for (const value of ["Manila", "Kim", "555 1234"]) assert.ok((await info.innerText()).includes(value));
    for (const label of ["Site address", "Contact person", "Phone"]) assert.equal(await field(label).count(), 0);
    assert.equal(await btn("Client").innerText(), "Client B");
    assert.equal((await pool.query("select count(*) from tm_task")).rows[0].count, "0");
    async function choose(group, names) {
      await btn("Choose " + group).click();
      const picker = page.getByRole("dialog", { name: "Choose " + group, exact: true });
      for (const name of names) {
        await picker.getByRole("checkbox", { name, exact: true }).check();
      }
      await picker.getByRole("button", { name: "Apply" }).click();
    }
    await choose("workers", ["Alex", "Jamie"]);
    assert.equal(await page.getByRole("textbox", { name: /^Role for/ }).count(), 0);
    await choose("drivers", ["Alex", "Jamie"]);
    await choose("vehicles", ["Van · AAA 123", "Van B · CCC 4567"]);
    const cards = page.locator('[data-slot="dispatch-assignments"]');
    const rows = (name) => cards.getByRole("region", { name, exact: true }).getByRole("listitem");
    for (const group of ["Workers","Drivers"]) assert.deepEqual(await rows(group).allInnerTexts(), ["Alex","Jamie"]);
    assert.deepEqual(await rows("Vehicles").allInnerTexts(), ["Van · AAA 123", "Van B · CCC 4567"]);
    const positions = () => cards.locator("section").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
    const mobile = await positions();
    assert.ok(mobile[0].bottom <= mobile[1].top && mobile[1].bottom <= mobile[2].top);
    await page.setViewportSize({width:1280,height:850});
    const desktop = await positions();
    assert.ok(desktop.every(card => card.top === desktop[0].top));
    assert.ok(desktop[0].right <= desktop[1].left && desktop[1].right <= desktop[2].left);
    await page.setViewportSize({width:360,height:800});
    await field("Departure").fill("08:15");
    await field("Expected arrival").fill("09:30");
    await field("Expected finish").fill("16:00");
    await width();
    await btn("Create task").click();
    await page.getByRole("dialog", { name: "Create a task", exact: true }).waitFor({ state: "hidden" });
    await page.goto(origin + "/admin/availability");
    await page.getByRole("table", { name: "Daily deployment", exact: true }).waitFor();
    await btn("Edit Job A").waitFor();
    const occurrences = await pool.query("SELECT wbs FROM tm_task WHERE title='Job A' ORDER BY scheduled_start");
    assert.deepEqual(occurrences.rows.map(row => row.wbs), ["1", "2"]);
    console.log("Booking and automatic recurring WBS passed");
    assert.equal((await pool.query("select count(*) from tm_booking")).rows[0].count, "8");
    await width();
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
    await btn("Copy deployment sheet").click();
    await page.getByText("Deployment sheet copied.").waitFor();
    const copy = await page.evaluate(() => navigator.clipboard.readText());
    for (const value of [
      "Manpower: Alex, Jamie",
      "Drivers: Alex, Jamie",
      "Van B · CCC 4567",
      "Client B",
      "Kim",
    ])
      assert.ok(copy.includes(value));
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
    assert.match(await popup.locator("body").innerText(), /Alex, Jamie/);
    await popup.close();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      btn("Download deployment PDF").click(),
    ]);
    assert.equal(await download.failure(), null);
    await btn("Edit Job A").click();
    await rows("Workers").first().waitFor();
    assert.equal(await rows("Workers").count(), 2);
    assert.equal(await rows("Vehicles").count(), 2);
    assert.equal(await rows("Drivers").count(), 2);
    await btn("Duplicate task").click();
    await rows("Workers").first().waitFor();
    assert.equal(await rows("Workers").count(), 2);
    await field("Start time").fill("08:00");
    await page.locator('input[name="endTime"]').fill("12:00");
    await page
      .getByText(/Available replacements include Terry/)
      .first()
      .waitFor();
    await btn("Choose drivers").click();
    const driverDialog = page.getByRole("dialog", { name: "Choose drivers" });
    await driverDialog.getByRole("checkbox", { name: "Alex" }).uncheck();
    assert.ok(await driverDialog.getByRole("checkbox", { name: "Alex" }).isDisabled());
    await btn("Close drivers picker").click();
    assert.equal(await rows("Drivers").count(), 2);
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
