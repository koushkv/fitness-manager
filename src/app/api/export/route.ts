import { NextResponse } from "next/server";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, activityStreams, bodyMetrics, gear, goals, profiles, routes, segmentEfforts, segments, strengthSets, targets } from "@/lib/db/schema";
import { apiError, requireApiUser } from "@/lib/server/api";

export const maxDuration = 300;

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Full data export.
 *  ?format=csv   – one row per activity (summary metrics)
 *  ?format=json  – everything, including raw sample streams (streamed to keep memory flat)
 */
export async function GET(req: Request) {
  try {
    const user = await requireApiUser();
    const format = new URL(req.url).searchParams.get("format") ?? "json";
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === "csv") {
      const rows = await db.select().from(activities).where(eq(activities.userId, user.id)).orderBy(asc(activities.startTime));
      const cols = [
        "id", "startTime", "name", "sport", "workoutType", "distanceM", "movingS", "elapsedS", "elevationGainM", "elevationLossM", "avgSpeed",
        "maxSpeed", "gapSpeed", "avgHr", "maxHr", "avgCadence", "avgPower", "normalizedPower", "maxPower", "deviceCalories", "rpe",
        "decouplingPct", "efficiencyFactor", "source", "device", "sourceFileName", "description",
      ] as const;
      const lines = [cols.join(",")];
      for (const r of rows) lines.push(cols.map((c) => csvCell(r[c])).join(","));
      return new NextResponse(lines.join("\n"), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="activities-${stamp}.csv"`,
          "cache-control": "private, no-store",
        },
      });
    }

    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          const write = (s: string) => controller.enqueue(enc.encode(s));
          const [profile, body, goalRows, targetRows, gearRows, segRows, effortRows, routeRows] = await Promise.all([
            db.select().from(profiles).where(eq(profiles.userId, user.id)),
            db.select().from(bodyMetrics).where(eq(bodyMetrics.userId, user.id)).orderBy(asc(bodyMetrics.date)),
            db.select().from(goals).where(eq(goals.userId, user.id)),
            db.select().from(targets).where(eq(targets.userId, user.id)),
            db.select().from(gear).where(eq(gear.userId, user.id)),
            db.select().from(segments).where(eq(segments.userId, user.id)),
            db.select().from(segmentEfforts).where(eq(segmentEfforts.userId, user.id)),
            db.select().from(routes).where(eq(routes.userId, user.id)),
          ]);
          write(`{"format":"fitness-manager-export","version":1,"exportedAt":${JSON.stringify(new Date().toISOString())},`);
          write(`"user":${JSON.stringify({ name: user.name, email: user.email })},`);
          write(`"profile":${JSON.stringify(profile[0] ?? null)},"bodyMetrics":${JSON.stringify(body)},"goals":${JSON.stringify(goalRows)},`);
          write(`"targets":${JSON.stringify(targetRows)},"gear":${JSON.stringify(gearRows)},"segments":${JSON.stringify(segRows)},`);
          write(`"segmentEfforts":${JSON.stringify(effortRows)},"routes":${JSON.stringify(routeRows)},"activities":[`);
          const ids = await db.select({ id: activities.id }).from(activities).where(eq(activities.userId, user.id)).orderBy(asc(activities.startTime));
          let first = true;
          for (let i = 0; i < ids.length; i += 25) {
            const batch = ids.slice(i, i + 25).map((r) => r.id);
            const [acts, streams, sets] = await Promise.all([
              db.select().from(activities).where(inArray(activities.id, batch)).orderBy(asc(activities.startTime)),
              db.select().from(activityStreams).where(inArray(activityStreams.activityId, batch)),
              db.select().from(strengthSets).where(inArray(strengthSets.activityId, batch)),
            ]);
            for (const a of acts) {
              const s = streams.find((x) => x.activityId === a.id)?.data ?? null;
              write(`${first ? "" : ","}${JSON.stringify({ ...a, streams: s, strengthSets: sets.filter((x) => x.activityId === a.id) })}`);
              first = false;
            }
          }
          write("]}");
          controller.close();
        } catch (e) {
          controller.error(e);
        }
      },
    });
    return new NextResponse(stream, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="fitness-export-${stamp}.json"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
