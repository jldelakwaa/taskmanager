import test from "node:test";
import assert from "node:assert/strict";
import { seedAdmin } from "./seed-admin.mjs";

test("new admin uses auth hashing API and normalized email", async () => {
  let saved;
  const pool = { query: async (_sql, values) => {
    assert.deepEqual(values, ["owner@example.com"]);
    return { rows: saved ? [saved] : [] };
  } };
  const auth = { api: { signUpEmail: async ({ body }) => {
    assert.equal(body.email, "owner@example.com");
    assert.equal(body.password, "test-password-for-seed");
    saved = { id: "seeded-user" };
    return { user: saved };
  } } };
  assert.deepEqual(await seedAdmin({ pool, auth, email: " Owner@Example.com ", password: "test-password-for-seed" }), { id: "seeded-user", created: true });
});

test("existing account requires explicit promotion and never calls signup", async () => {
  const options = { pool: { query: async () => ({ rows: [{ id: "existing" }] }) }, auth: {}, email: "owner@example.com" };
  await assert.rejects(seedAdmin(options), /--existing-user/);
  assert.deepEqual(await seedAdmin({ ...options, allowExisting: true }), { id: "existing", created: false });
});

test("synthetic duplicate response cannot grant admin to a raced signup", async () => {
  let calls = 0;
  await assert.rejects(seedAdmin({
    pool: { query: async () => ({ rows: ++calls === 1 ? [] : [{ id: "other-user" }] }) },
    auth: { api: { signUpEmail: async () => ({ user: { id: "synthetic-user" } }) } },
    email: "owner@example.com", password: "test-password-for-seed",
  }), /could not be confirmed/);
});

test("invalid email or password never creates an account", async () => {
  await assert.rejects(seedAdmin({ email: "bad" }), /valid email/);
  await assert.rejects(seedAdmin({ email: "owner@example.com", pool: { query: async () => ({ rows: [] }) }, password: "short" }), /12-128/);
});

test("existing-account mode cannot silently create a new login account", async () => {
  await assert.rejects(seedAdmin({ email: "missing@example.com", allowExisting: true,
    pool: { query: async () => ({ rows: [] }) }, auth: {},
  }), /No existing account/);
});
