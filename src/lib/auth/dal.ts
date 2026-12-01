import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/lib/db";
import { profiles, type Profile } from "@/lib/db/schema";
import { validateSession, type SessionUser } from "./session";

/** Current user for this request (deduplicated per render). */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  // Always evaluate per request: the database URL and the session cookie are runtime inputs.
  await connection();
  if (!isDbConfigured()) return null;
  return validateSession();
});

/** Use in every protected page / action. Redirects to /login when there is no valid session. */
export async function requireUser(): Promise<SessionUser> {
  await connection();
  if (!isDbConfigured()) redirect("/setup");
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export const getProfile = cache(async (userId: string): Promise<Profile> => {
  const rows = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (rows[0]) return rows[0];
  await db.insert(profiles).values({ userId }).onConflictDoNothing();
  const again = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return again[0];
});
