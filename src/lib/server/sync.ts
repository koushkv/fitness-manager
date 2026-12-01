import "server-only";
import { gunzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { desc, eq, sql } from "drizzle-orm";
import { db, isDbConfigured } from "@/lib/db";
import { syncEvents } from "@/lib/db/schema";
import { verifyBearer } from "@/lib/auth/tokens";
import { getProfile } from "@/lib/auth/dal";
import { isRateLimited, recordFailure } from "@/lib/auth/rate-limit";
import { parsedActivitySchema } from "@/lib/validation";
import { ingestActivity } from "./ingest";
import { fillEmptyProfile, upsertDailyHealth } from "./health";
import type { ParsedActivity } from "@/lib/analysis/types";
import type { DailyHealth, HealthProfile } from "@/lib/parsers/healthTypes";

const MAX_BODY = 25 * 1024 * 1024;
/** Stop starting new workouts after this long so the function never times out mid-write. */
const TIME_BUDGET_MS = 45_000;

export class SyncError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function authenticateSync(req: Request) {
  if (!isDbConfigured()) throw new SyncError(503, "Database not configured");
  const ip = (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
  const key = `sync:${ip}`;
  if (await isRateLimited(key)) throw new SyncError(429, "Too many failed authentication attempts");
  const auth = await verifyBearer(req);
  if (!auth) {
    await recordFailure(key);
    throw new SyncError(401, "Missing or invalid token. Send header  Authorization: Bearer <your sync token>");
  }
  return auth;
}

export async function readSyncBody(req: Request): Promise<{ json: unknown; bytes: number }> {
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > MAX_BODY) throw new SyncError(413, "Payload too large – enable Batch Requests in Health Auto Export");
  let raw = buf;
  const enc = (req.headers.get("content-encoding") ?? req.headers.get("x-body-encoding") ?? "").toLowerCase();
  if (enc.includes("gzip") || (buf[0] === 0x1f && buf[1] === 0x8b)) {
    try {
      raw = gunzipSync(buf, { maxOutputLength: 200 * 1024 * 1024 });
    } catch {
      throw new SyncError(400, "Could not decompress body");
    }
  }
  try {
    return { json: JSON.parse(raw.toString("utf8")), bytes: buf.length };
  } catch {
    throw new SyncError(400, "Body is not valid JSON");
  }
}

export interface SyncOutcome {
  workoutsReceived: number;
  workoutsCreated: number;
  workoutsDuplicate: number;
  daysOfMetrics: number;
  messages: string[];
  incomplete: boolean;
  created: { id: string; name: string }[];
}

/** Store parsed workouts and daily metrics for a user. Each workout is isolated so one bad record never blocks the rest. */
export async function applySync(
  userId: string,
  data: { workouts: ParsedActivity[]; daily: DailyHealth[]; profile?: HealthProfile },
  started: number,
): Promise<SyncOutcome> {
  const profile = await getProfile(userId);
  const out: SyncOutcome = {
    workoutsReceived: data.workouts.length,
    workoutsCreated: 0,
    workoutsDuplicate: 0,
    daysOfMetrics: data.daily.length,
    messages: [],
    incomplete: false,
    created: [],
  };
  if (data.daily.length) await upsertDailyHealth(userId, data.daily);
  if (data.profile && Object.keys(data.profile).length) await fillEmptyProfile(userId, data.profile);
  // oldest first so records and fitness build up in order
  const workouts = [...data.workouts].sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (const w of workouts) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      out.incomplete = true;
      out.messages.push(`Time budget reached; ${workouts.length - out.workoutsCreated - out.workoutsDuplicate} workouts left for the next request.`);
      break;
    }
    const valid = parsedActivitySchema.safeParse(w);
    if (!valid.success) {
      out.messages.push(`Skipped ${w.sport} at ${w.startTime}: ${valid.error.issues[0]?.message ?? "invalid"}`);
      continue;
    }
    try {
      const r = await ingestActivity(userId, profile.timezone, valid.data as ParsedActivity);
      if (r.duplicateOf) out.workoutsDuplicate++;
      else {
        out.workoutsCreated++;
        out.created.push({ id: r.id, name: r.name });
      }
    } catch (e) {
      out.messages.push(`Failed ${w.sport} at ${w.startTime}: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  if (out.workoutsCreated || out.daysOfMetrics) revalidatePath("/", "layout");
  return out;
}

export async function logSync(params: {
  userId: string;
  tokenId: string | null;
  source: string;
  automation: string | null;
  outcome: SyncOutcome | null;
  bytes: number;
  started: number;
  error?: string;
}) {
  const o = params.outcome;
  const status = params.error ? "error" : o && (o.incomplete || o.messages.some((m) => m.startsWith("Failed"))) ? "partial" : "ok";
  await db.insert(syncEvents).values({
    userId: params.userId,
    tokenId: params.tokenId,
    source: params.source,
    automation: params.automation?.slice(0, 120) ?? null,
    status,
    workoutsReceived: o?.workoutsReceived ?? 0,
    workoutsCreated: o?.workoutsCreated ?? 0,
    workoutsDuplicate: o?.workoutsDuplicate ?? 0,
    daysOfMetrics: o?.daysOfMetrics ?? 0,
    bytes: params.bytes,
    durationMs: Date.now() - params.started,
    messages: [...(params.error ? [params.error] : []), ...(o?.messages ?? [])].slice(0, 50),
  });
  // keep the log bounded
  await db.execute(
    // delete everything older than the newest 500 events for this user
    sql`delete from ${syncEvents} where ${syncEvents.userId} = ${params.userId} and ${syncEvents.id} not in (select id from ${syncEvents} where ${syncEvents.userId} = ${params.userId} order by ${syncEvents.createdAt} desc limit 500)`,
  );
}

export function syncResponse(outcome: SyncOutcome) {
  // 503 asks the client to retry; already-stored workouts are skipped as duplicates next time.
  return NextResponse.json(
    {
      ok: !outcome.incomplete,
      workoutsReceived: outcome.workoutsReceived,
      workoutsCreated: outcome.workoutsCreated,
      workoutsAlreadyPresent: outcome.workoutsDuplicate,
      daysOfMetrics: outcome.daysOfMetrics,
      messages: outcome.messages,
    },
    { status: outcome.incomplete ? 503 : 200 },
  );
}

export function syncErrorResponse(e: unknown) {
  if (e instanceof SyncError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
  console.error("sync failed", e);
  return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Unexpected error" }, { status: 500 });
}

export async function lastSync(userId: string) {
  return (await db.select().from(syncEvents).where(eq(syncEvents.userId, userId)).orderBy(desc(syncEvents.createdAt)).limit(1))[0] ?? null;
}
