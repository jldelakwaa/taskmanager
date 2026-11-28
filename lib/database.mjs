import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";

// Shared by Better Auth, workspace APIs, and every database CLI.
export function databaseOptions(env = process.env) {
  let connectionString = env.DATABASE_URL;
  let ssl;
  if (connectionString && (env.DATABASE_SSL_CA || env.DATABASE_SSL_CA_FILE)) {
    const url = new URL(connectionString);
    // pg otherwise replaces the explicit TLS configuration with URL options.
    for (const key of ["sslmode", "sslcert", "sslkey", "sslrootcert", "uselibpqcompat"]) {
      url.searchParams.delete(key);
    }
    connectionString = url.toString();
    ssl = {
      ca: env.DATABASE_SSL_CA?.replace(/\\n/g, "\n")
        || readFileSync(resolve(env.DATABASE_SSL_CA_FILE), "utf8"),
      rejectUnauthorized: true,
    };
  }
  const max = Number(env.DATABASE_POOL_MAX);
  return {
    connectionString,
    max: Number.isInteger(max) && max >= 1 && max <= 20 ? max : 5,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 60000,
    ...(ssl ? { ssl } : {}),
  };
}

export function createDatabasePool(max) {
  const options = databaseOptions();
  return new Pool({ ...options, ...(max === undefined ? {} : { max }) });
}
