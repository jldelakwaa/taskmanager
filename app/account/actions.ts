"use server";

import { requireSession } from "@/lib/session";
import { pool } from "@/lib/auth-options.mjs";

export async function endOtherSession(id: string) {
  const { session, user } = await requireSession();
  if (typeof id !== "string" || !id || id.length > 256 || id === session.id) return false;
  const result = await pool.query(
    'DELETE FROM "session" WHERE id=$1 AND "userId"=$2 AND id<>$3',
    [id, user.id, session.id],
  );
  return result.rowCount === 1;
}
