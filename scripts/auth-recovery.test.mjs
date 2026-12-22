import test from "node:test";
import nodemailer from "nodemailer";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Pool } from "pg";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { authEmailConfigured, sendAuthEmail } from "../lib/auth-email.mjs";
import { passwordSetupHooks, passwordSetupRequired } from "../lib/password-setup.mjs";
import { migrateWorkspace } from "./migrate-workspace.mjs";

test("email transport is optional, validates origin, and hides provider failures", async () => {
  assert.equal(authEmailConfigured({}), false);
  const env = { RESEND_API_KEY: "test-only-key", AUTH_EMAIL_FROM: "Task Manager <auth@example.test>", BETTER_AUTH_URL: "https://app.example.test" };
  let delivery;
  await sendAuthEmail({ email: "member@example.test", url: "https://app.example.test/api/auth/reset-password/test-token", kind: "reset" }, {
    env, fetcher: async (url, request) => { delivery = { url, ...JSON.parse(request.body) }; return { ok: true }; },
  });
  assert.equal(delivery.url, "https://api.resend.com/emails");
  assert.match(delivery.text, /30 minutes/);
  assert.deepEqual(delivery.to, ["member@example.test"]);
  await assert.rejects(sendAuthEmail({ email: "x@example.test", url: "https://evil.example/reset", kind: "reset" }, { env }), /Invalid authentication/);
  await assert.rejects(sendAuthEmail({ email: "x@example.test", url: "https://app.example.test/reset", kind: "reset" }, { env, fetcher: async () => ({ ok: false }) }), /^Error: Authentication email delivery failed\.$/);
});

test("Workspace SMTP sends verification and reset messages using only the app password", async () => {
  const env = {
    BETTER_AUTH_URL: "https://app.example.test",
    AUTH_EMAIL_FROM: "sender@example.test",
    GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
  };
  assert.equal(authEmailConfigured(env), true);
  assert.equal(authEmailConfigured({ ...env, GMAIL_APP_PASSWORD: "", KINTONE_PASSWORD: "abcdefghijklmnop" }), false);
  assert.equal(authEmailConfigured({ ...env, GMAIL_APP_PASSWORD: "short" }), false);
  assert.equal(authEmailConfigured({ GMAIL_APP_EMAIL: env.AUTH_EMAIL_FROM, GMAIL_APP_PASSWORD: env.GMAIL_APP_PASSWORD }), true);
  const messages = [];
  const createTransport = options => {
    assert.equal(options.host, "smtp.gmail.com");
    assert.equal(options.port, 465);
    assert.equal(options.secure, true);
    assert.deepEqual(options.auth, { user: env.AUTH_EMAIL_FROM, pass: "abcdefghijklmnop" });
    const transport = nodemailer.createTransport({ jsonTransport: true });
    return { async sendMail(message) {
      const result = await transport.sendMail(message);
      messages.push(JSON.parse(result.message));
    } };
  };
  const email = "member@example.test";
  for (const kind of ["verify", "reset"]) {
    const url = env.BETTER_AUTH_URL + "/api/auth/" + kind + "?token=example";
    await sendAuthEmail({ email, url, kind }, { env, createTransport });
    const message = messages.at(-1);
    assert.equal(message.from.address, env.AUTH_EMAIL_FROM);
    assert.equal(message.to[0].address, email);
    assert.ok(message.text.includes(url));
    assert.match(message.text, kind === "verify" ? /one hour/ : /30 minutes/);
    assert.match(message.subject, kind === "verify" ? /Verify/ : /Reset/);
  }
  await assert.rejects(sendAuthEmail({ email, url: "https://wrong.example.test/reset", kind: "reset" },
    { env, createTransport }), /Invalid authentication email URL/);
  assert.equal(messages.length, 2);
  await assert.rejects(sendAuthEmail({ email, url: env.BETTER_AUTH_URL + "/reset", kind: "reset" }, {
    env, createTransport: () => ({ sendMail: async () => { throw new Error("private SMTP details"); } }),
  }), /^Error: Authentication email delivery failed\.$/);
});

test("real auth recovery, verification, session revocation, and bigint rate limits", async t => {
  const db = await PGlite.create();
  const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 5 });
  let pool;
  try {
    await socket.start();
    pool = new Pool({ connectionString: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`, max: 1 });
    // Import after isolating DB environment. Never read the checkout's .env.
    Object.assign(process.env, { DATABASE_URL: `postgresql://postgres:postgres@${socket.getServerConn()}/postgres`, DATABASE_SSL_CA: "", DATABASE_SSL_CA_FILE: "", RESEND_API_KEY: "", AUTH_EMAIL_FROM: "" });
    const { authOptions, pool: unusedPool } = await import("../lib/auth-options.mjs");
    await unusedPool.end();
    const sent = [];
    const options = { ...authOptions, database: pool, hooks: passwordSetupHooks(pool), baseURL: "http://localhost:39876", secret: randomBytes(32).toString("hex"),
      logger: { disabled: true },
      emailAndPassword: { ...authOptions.emailAndPassword, sendResetPassword: async value => { sent.push(value); } },
      emailVerification: { ...authOptions.emailVerification, sendOnSignUp: false, sendVerificationEmail: async value => { sent.push(value); } },
    };
    await (await getMigrations(options)).runMigrations();
    await migrateWorkspace(pool, true);
    const auth = betterAuth(options);
    const originalPassword = randomBytes(24).toString("hex");
    const user = (await auth.api.signUpEmail({ body: { name: "Recovery Member", email: "recovery@example.test", password: originalPassword } })).user;
    const requestReset = email => auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
    let resetToken;
    await t.test("unknown accounts get the same successful response without email", async () => {
      const known = await requestReset(user.email);
      resetToken = sent.at(-1).token;
      const count = sent.length;
      const unknown = await requestReset("missing@example.test");
      assert.deepEqual(known, unknown);
      assert.equal(sent.length, count);
    });
    await t.test("weak passwords preserve link; successful reset revokes sessions and rejects replay", async () => {
      assert.ok((await pool.query('SELECT * FROM "session" WHERE "userId"=$1', [user.id])).rowCount > 0);
      await assert.rejects(auth.api.resetPassword({ body: { token: resetToken, newPassword: "short" } }));
      const replacement = randomBytes(24).toString("hex");
      await auth.api.resetPassword({ body: { token: resetToken, newPassword: replacement } });
      assert.equal((await pool.query('SELECT * FROM "session" WHERE "userId"=$1', [user.id])).rowCount, 0);
      await assert.rejects(auth.api.signInEmail({ body: { email: user.email, password: originalPassword } }));
      await auth.api.signInEmail({ body: { email: user.email, password: replacement } });
      await assert.rejects(auth.api.resetPassword({ body: { token: resetToken, newPassword: originalPassword } }));
    });
    await t.test("expired tokens fail without changing credentials", async () => {
      await requestReset(user.email);
      const token = sent.at(-1).token;
      await pool.query('UPDATE verification SET "expiresAt"=now()-interval \'1 hour\'');
      await assert.rejects(auth.api.resetPassword({ body: { token, newPassword: originalPassword } }));
    });
    await t.test("email ownership is verified without automatic login", async () => {
      await auth.api.sendVerificationEmail({ body: { email: user.email, callbackURL: "/sign-in?verified=1" } });
      const response = await auth.handler(new Request(sent.at(-1).url));
      assert.equal(response.status, 302);
      assert.equal((await pool.query('SELECT "emailVerified" FROM "user" WHERE id=$1', [user.id])).rows[0].emailVerified, true);
      assert.equal(response.headers.get("set-cookie"), null);
    });
    await t.test("database bigint rate-limit timestamps reject the fourth reset request", async () => {
      const type = (await pool.query("SELECT data_type FROM information_schema.columns WHERE table_name='rateLimit' AND column_name='lastRequest'")).rows[0].data_type;
      assert.equal(type, "bigint");
      for (let i = 0; i < 4; i++) {
        const response = await auth.handler(new Request("http://localhost:39876/api/auth/request-password-reset", { method: "POST",
          headers: { "content-type": "application/json", origin: "http://localhost:39876", "x-forwarded-for": "192.0.2.55" },
          body: JSON.stringify({ email: "missing@example.test", redirectTo: "/reset-password" }),
        }));
        assert.equal(response.status, i < 3 ? 200 : 429);
      }
    });
    await t.test("temporary admin setup survives failures/reset and only a different authenticated password clears it", async () => {
      const temporary = randomBytes(24).toString("hex"), replacement = randomBytes(24).toString("hex"), resetPassword = randomBytes(24).toString("hex");
      const admin = (await auth.api.signUpEmail({ body: { name: "New Admin", email: "temporary-admin@example.test", password: temporary } })).user;
      const hash = (await pool.query('SELECT password FROM "account" WHERE "userId"=$1 AND "providerId"=\'credential\'', [admin.id])).rows[0].password;
      await pool.query("INSERT INTO tm_password_setup(user_id,initial_password_hash) VALUES ($1,$2)", [admin.id,hash]);
      const login = async password => {
        const response = await auth.api.signInEmail({ body: { email: admin.email, password }, asResponse: true });
        assert.equal(response.status,200);
        return new Headers({ cookie: response.headers.getSetCookie().map(value=>value.split(";")[0]).join("; ") });
      };
      let headers = await login(temporary);
      const change = async (currentPassword,newPassword) => {
        try { return await auth.api.changePassword({ headers, body: { currentPassword,newPassword,revokeOtherSessions:false }, asResponse:true }); }
        catch(error) { if(error.statusCode) return Response.json(error.body,{status:error.statusCode});throw error; }
      };
      assert.equal(await passwordSetupRequired(pool,admin.id),true);
      const reused = await change(temporary,temporary);
      assert.equal(reused.status,400);assert.equal((await reused.json()).code,"TEMPORARY_PASSWORD_REUSED");
      assert.equal((await change("incorrect-current",replacement)).status,400);
      assert.equal((await change(temporary,"short")).status,400);
      assert.equal(await passwordSetupRequired(pool,admin.id),true);
      assert.equal((await pool.query('SELECT password FROM "account" WHERE "userId"=$1',[admin.id])).rows[0].password,hash);
      await requestReset(admin.email);
      await auth.api.resetPassword({ body: { token:sent.at(-1).token,newPassword:resetPassword } });
      assert.equal(await passwordSetupRequired(pool,admin.id),true,"resetting credentials cannot skip initial setup");
      headers=await login(resetPassword);
      const anotherSession=await login(resetPassword);
      assert.equal((await change(resetPassword,temporary)).status,400,"original temporary password stays rejected after a reset");
      const changed=await change(resetPassword,replacement);
      assert.equal(changed.status,200);assert.ok(changed.headers.getSetCookie().length>0);
      assert.equal(await passwordSetupRequired(pool,admin.id),false);
      assert.equal(await auth.api.getSession({headers}),null);
      assert.equal(await auth.api.getSession({headers:anotherSession}),null);
      assert.equal((await pool.query('SELECT count(*)::int AS count FROM "session" WHERE "userId"=$1',[admin.id])).rows[0].count,1);
      headers=await login(replacement);
      assert.equal((await change(replacement,randomBytes(24).toString("hex"))).status,200,"ordinary password changes still work after setup");
      assert.equal(await passwordSetupRequired(pool,user.id),false,"existing users are not enrolled");
    });
  } finally { if (pool) await pool.end(); await socket.stop(); await db.close(); }
});
