import { existsSync } from "node:fs";
import { verifyGmail } from "../lib/auth-email.mjs";

for (const path of [".env.local", ".env"]) {
  if (existsSync(path)) process.loadEnvFile(path);
}
try {
  await verifyGmail();
  console.log("Google SMTP authentication succeeded. No email was sent.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
