import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { pool } from "./auth-options.mjs";
import { resolveCompany, resolveCompanyContext } from "./company-store.mjs";

export const COMPANY_COOKIE = "taskmanager-company";
export async function selectedCompany(
  userId: string,
  expectedId?: string | null,
) {
  const selected = (await cookies()).get(COMPANY_COOKIE)?.value;
  return resolveCompany(pool, userId, selected, expectedId || undefined);
}

// React cache deduplicates only inside a render request, never across users or requests.
export const currentCompanyContext = cache(async (userId: string) =>
  resolveCompanyContext(
    pool,
    userId,
    (await cookies()).get(COMPANY_COOKIE)?.value,
  ),
);
