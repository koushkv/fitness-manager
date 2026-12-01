import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, activityStreams, segmentEfforts, segments, type Segment } from "@/lib/db/schema";
import { findSegmentEfforts, routeTouches, type SegmentGeometry } from "@/lib/analysis/segments";
import { decodePolyline } from "@/lib/analysis/geo";
import { type Sport, sportFamily } from "@/lib/analysis/sports";

function geometry(seg: Segment): SegmentGeometry {
  return {
    startLat: seg.startLat,
    startLng: seg.startLng,
    endLat: seg.endLat,
    endLng: seg.endLng,
    distanceM: seg.distanceM,
    fingerprint: seg.fingerprint,
  };
}

/** Match all of the user's segments against one activity (called after upload). */
export async function matchSegmentsForActivity(userId: string, activityId: string) {
  const act = (
    await db
      .select({ id: activities.id, sport: activities.sport, polyline: activities.polyline, startTime: activities.startTime })
      .from(activities)
      .where(and(eq(activities.id, activityId), eq(activities.userId, userId)))
      .limit(1)
  )[0];
  if (!act?.polyline) return 0;
  const fam = sportFamily(act.sport as Sport);
  const segs = await db
    .select()
    .from(segments)
    .where(and(eq(segments.userId, userId), eq(segments.sportFamily, fam)));
  if (!segs.length) return 0;
  const pts = decodePolyline(act.polyline);
  const candidates = segs.filter((s) => routeTouches(pts, geometry(s)));
  if (!candidates.length) return 0;
  const streamRow = (await db.select().from(activityStreams).where(eq(activityStreams.activityId, activityId)).limit(1))[0];
  if (!streamRow) return 0;
  let n = 0;
  for (const seg of candidates) {
    const matches = findSegmentEfforts(streamRow.data, geometry(seg));
    for (const m of matches) {
      await db
        .insert(segmentEfforts)
        .values({
          userId,
          segmentId: seg.id,
          activityId,
          elapsedS: m.elapsedS,
          startOffsetS: m.startOffsetS,
          avgHr: m.avgHr,
          avgPower: m.avgPower,
          achievedAt: new Date(act.startTime.getTime() + m.startOffsetS * 1000),
        })
        .onConflictDoNothing();
      n++;
    }
  }
  return n;
}

/** Scan the user's history for efforts on a (new) segment. */
export async function matchActivitiesForSegment(userId: string, segmentId: string) {
  const seg = (await db.select().from(segments).where(and(eq(segments.id, segmentId), eq(segments.userId, userId))).limit(1))[0];
  if (!seg) return 0;
  const g = geometry(seg);
  const rows = await db
    .select({ id: activities.id, sport: activities.sport, polyline: activities.polyline, startTime: activities.startTime })
    .from(activities)
    .where(and(eq(activities.userId, userId), eq(activities.hasGps, true)));
  const candidates = rows.filter(
    (r) => r.polyline && sportFamily(r.sport as Sport) === seg.sportFamily && routeTouches(decodePolyline(r.polyline), g),
  );
  let n = 0;
  for (let i = 0; i < candidates.length; i += 20) {
    const batch = candidates.slice(i, i + 20);
    const streams = await db
      .select()
      .from(activityStreams)
      .where(inArray(activityStreams.activityId, batch.map((b) => b.id)));
    for (const st of streams) {
      const act = batch.find((b) => b.id === st.activityId)!;
      for (const m of findSegmentEfforts(st.data, g)) {
        await db
          .insert(segmentEfforts)
          .values({
            userId,
            segmentId: seg.id,
            activityId: act.id,
            elapsedS: m.elapsedS,
            startOffsetS: m.startOffsetS,
            avgHr: m.avgHr,
            avgPower: m.avgPower,
            achievedAt: new Date(act.startTime.getTime() + m.startOffsetS * 1000),
          })
          .onConflictDoNothing();
        n++;
      }
    }
  }
  return n;
}
