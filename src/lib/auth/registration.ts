import "server-only";
import { count } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";

/**
 * Single-owner app: exactly one login exists. The owner account is created on
 * first run; once it exists, account creation is permanently closed.
 */
export async function ownerExists(): Promise<boolean> {
  const [{ n }] = await db.select({ n: count() }).from(users);
  return n > 0;
}
