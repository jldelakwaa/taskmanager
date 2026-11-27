import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "pg";
import { databaseOptions } from "../lib/database.mjs";

test("URL TLS flags cannot override certificate and hostname verification", () => {
  const options = databaseOptions({
    DATABASE_URL: "postgresql://user:password@db.example.test/postgres?sslmode=no-verify&sslrootcert=missing&uselibpqcompat=true",
    DATABASE_SSL_CA_FILE: "supabase/prod-ca-2021.crt",
  });
  const client = new Client(options);
  assert.equal(client.ssl.rejectUnauthorized, true);
  assert.match(client.ssl.ca, /BEGIN CERTIFICATE/);
  assert.equal(new URL(options.connectionString).search, "");
});

test("inline PEM supports hosted secrets and missing CA files fail closed", () => {
  const options = databaseOptions({ DATABASE_URL: "postgresql://localhost/test", DATABASE_SSL_CA: "line1\\nline2", DATABASE_POOL_MAX: "2" });
  assert.equal(options.ssl.ca, "line1\nline2");
  assert.equal(options.max, 2);
  assert.throws(() => databaseOptions({ DATABASE_URL: "postgresql://localhost/test", DATABASE_SSL_CA_FILE: "missing-certificate.crt" }), /ENOENT/);
});

test("isolated local databases can connect without TLS", () => {
  assert.equal(databaseOptions({ DATABASE_URL: "postgresql://localhost/test", DATABASE_POOL_MAX: "999" }).max, 5);
  assert.equal(databaseOptions({ DATABASE_URL: "postgresql://localhost/test" }).ssl, undefined);
});
