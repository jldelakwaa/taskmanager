import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Pool } from "pg";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { authEmailConfigured, sendAuthEmail } from "../lib/auth-email.mjs";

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
    const options = { ...authOptions, database: pool, baseURL: "http://localhost:39876", secret: randomBytes(32).toString("hex"),
      logger: { disabled: true },
      emailAndPassword: { ...authOptions.emailAndPassword, sendResetPassword: async value => { sent.push(value); } },
      emailVerification: { ...authOptions.emailVerification, sendOnSignUp: false, sendVerificationEmail: async value => { sent.push(value); } },
    };
    await (await getMigrations(options)).runMigrations();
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
  } finally { if (pool) await pool.end(); await socket.stop(); await db.close(); }
});
