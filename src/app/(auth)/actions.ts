"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { profiles, users } from "@/lib/db/schema";
import { getDummyHash, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, destroySession } from "@/lib/auth/session";
import { clearFailures, isRateLimited, recordFailure } from "@/lib/auth/rate-limit";
import { safeTz } from "@/lib/format";

export type AuthState = { error?: string | null; email?: string } | undefined;

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export async function login(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: "Enter your email and password." };
  const { email, password } = parsed.data;
  const ip = await clientIp();
  const keys = [`login:${email}`, `ip:${ip}`];
  for (const k of keys) {
    if (await isRateLimited(k)) return { error: "Too many failed attempts. Try again in 15 minutes.", email };
  }
  const user = (await db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  const ok = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
  if (!user || !ok) {
    for (const k of keys) await recordFailure(k);
    return { error: "Incorrect email or password.", email };
  }
  await clearFailures(`login:${email}`);
  await createSession(user.id, (await headers()).get("user-agent"));
  const next = String(formData.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

const setupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: z.string().min(10, "Use at least 10 characters").max(200, "Password is too long"),
  confirm: z.string(),
  timezone: z.string().max(64).optional(),
});

/** Creates the single owner login. Refuses if any account already exists. */
export async function createOwner(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = setupSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
    timezone: formData.get("timezone") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form.", email: String(formData.get("email") ?? "") };
  }
  const { name, email, password, confirm, timezone } = parsed.data;
  if (password !== confirm) return { error: "Passwords do not match.", email };
  const passwordHash = await hashPassword(password);

  const userId = await db.transaction(async (tx) => {
    // serialise concurrent first-run attempts
    await tx.execute(sql`select pg_advisory_xact_lock(727274)`);
    const [{ n }] = await tx.select({ n: count() }).from(users);
    if (n > 0) return null;
    const [u] = await tx.insert(users).values({ name, email, passwordHash }).returning({ id: users.id });
    await tx.insert(profiles).values({ userId: u.id, timezone: safeTz(timezone) }).onConflictDoNothing();
    return u.id;
  });
  if (!userId) return { error: "This app already has its owner login. Log in instead." };
  await createSession(userId, (await headers()).get("user-agent"));
  redirect("/settings?welcome=1");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
