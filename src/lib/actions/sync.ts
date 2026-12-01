"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { apiTokens } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { createApiToken } from "@/lib/auth/tokens";

export type TokenState = { error?: string | null; token?: string; name?: string } | undefined;

export async function createSyncToken(_prev: TokenState, fd: FormData): Promise<TokenState> {
  const user = await requireUser();
  const name = String(fd.get("name") ?? "").trim() || "iPhone";
  if (name.length > 60) return { error: "Name is too long" };
  const active = await db.select({ id: apiTokens.id }).from(apiTokens).where(and(eq(apiTokens.userId, user.id), isNull(apiTokens.revokedAt)));
  if (active.length >= 10) return { error: "You already have 10 active tokens. Revoke one first." };
  const { token } = await createApiToken(user.id, name);
  revalidatePath("/settings/sync");
  return { token, name };
}

export async function revokeSyncToken(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, user.id)));
  revalidatePath("/settings/sync");
}
