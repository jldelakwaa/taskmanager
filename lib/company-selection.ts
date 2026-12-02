import "server-only";
import { cookies } from "next/headers";
import { pool } from "./auth-options.mjs";
import { resolveCompany } from "./company-store.mjs";

export const COMPANY_COOKIE = "taskmanager-company";
export async function selectedCompany(
  userId: string,
  expectedId?: string | null,
) {
  const selected = (await cookies()).get(COMPANY_COOKIE)?.value;
  return resolveCompany(pool, userId, selected, expectedId || undefined);
}
