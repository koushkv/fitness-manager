import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { authAttempts } from "@/lib/db/schema";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

/** True when the key has exceeded the allowed number of failed attempts in the window. */
export async function isRateLimited(key: string): Promise<boolean> {
  const row = (await db.select().from(authAttempts).where(eq(authAttempts.key, key)).limit(1))[0];
  if (!row) return false;
  if (Date.now() - row.windowStart.getTime() > WINDOW_MS) return false;
  return row.count >= MAX_ATTEMPTS;
}

export async function recordFailure(key: string) {
  const now = new Date();
  const cutoff = new Date(Date.now() - WINDOW_MS);
  await db
    .insert(authAttempts)
    .values({ key, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: authAttempts.key,
      set: {
        count: sql`CASE WHEN ${authAttempts.windowStart} < ${cutoff} THEN 1 ELSE ${authAttempts.count} + 1 END`,
        windowStart: sql`CASE WHEN ${authAttempts.windowStart} < ${cutoff} THEN ${now} ELSE ${authAttempts.windowStart} END`,
      },
    });
}

export async function clearFailures(key: string) {
  await db.delete(authAttempts).where(eq(authAttempts.key, key));
}
