import { runAdminSeed } from "./seed-admin.mjs";

runAdminSeed("platform").catch(error => {
  const safe = /^(Set |This account |No existing |ADMINPLATFORM_SEED_PASSWORD |Account creation )/.test(error.message);
  console.error(safe ? error.message : "Platform admin seed failed. Check database configuration and migrations. Existing passwords were not reset.");
  process.exitCode = 1;
});
