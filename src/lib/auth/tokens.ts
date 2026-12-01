import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { apiTokens } from "@/lib/db/schema";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** Creates a sync token. The plain token is returned once and only its hash is stored. */
export async function createApiToken(userId: string, name: string) {
  const token = `fm_${randomBytes(32).toString("base64url")}`;
  const [row] = await db
    .insert(apiTokens)
    .values({ userId, name, tokenHash: hash(token), prefix: token.slice(0, 10) })
    .returning();
  return { token, row };
}

/** Resolves `Authorization: Bearer <token>` to a user. */
export async function verifyBearer(req: Request): Promise<{ userId: string; tokenId: string } | null> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(fm_[A-Za-z0-9_-]{20,100})\s*$/.exec(h);
  if (!m) return null;
  const row = (
    await db
      .select({ id: apiTokens.id, userId: apiTokens.userId })
      .from(apiTokens)
      .where(and(eq(apiTokens.tokenHash, hash(m[1])), isNull(apiTokens.revokedAt)))
      .limit(1)
  )[0];
  if (!row) return null;
  await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.id));
  return { userId: row.userId, tokenId: row.id };
}
