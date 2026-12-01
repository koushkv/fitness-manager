"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { segments } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { getActivity, getStreams } from "@/lib/server/queries";
import { encodePolyline, resampleByDistance, simplify } from "@/lib/analysis/geo";
import { elevationGainLoss } from "@/lib/analysis/summarize";
import { type Sport, sportFamily } from "@/lib/analysis/sports";
import { matchActivitiesForSegment } from "@/lib/server/segments";
import type { FormState } from "./activities";

const schema = z.object({
  activityId: z.string().uuid(),
  name: z.string().trim().min(1, "Give the segment a name").max(120),
  startS: z.coerce.number().min(0),
  endS: z.coerce.number().min(0),
});

export async function createSegment(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = schema.safeParse({
    activityId: fd.get("activityId"),
    name: fd.get("name"),
    startS: fd.get("startS"),
    endS: fd.get("endS"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid segment" };
  const { activityId, name, startS, endS } = parsed.data;
  if (endS <= startS) return { error: "The end must be after the start" };
  const act = await getActivity(user.id, activityId);
  if (!act) return { error: "Activity not found" };
  const s = await getStreams(activityId);
  if (!s?.lat || !s.lng || !s.dist) return { error: "This activity has no GPS track" };
  const pts: [number, number][] = [];
  const alts: number[] = [];
  let d0: number | null = null;
  let d1: number | null = null;
  for (let i = 0; i < s.t.length; i++) {
    if (s.t[i] < startS || s.t[i] > endS) continue;
    const la = s.lat[i];
    const ln = s.lng[i];
    if (la === null || ln === null) continue;
    pts.push([la, ln]);
    if (s.alt?.[i] != null) alts.push(s.alt[i]!);
    const d = s.dist[i];
    if (d !== null) {
      if (d0 === null) d0 = d;
      d1 = d;
    }
  }
  if (pts.length < 5 || d0 === null || d1 === null) return { error: "Select a longer section" };
  const distanceM = d1 - d0;
  if (distanceM < 200) return { error: "Segments must be at least 200 m long" };
  const simple = simplify(pts, 3);
  const [row] = await db
    .insert(segments)
    .values({
      userId: user.id,
      name,
      sportFamily: sportFamily(act.sport as Sport),
      polyline: encodePolyline(simple),
      fingerprint: resampleByDistance(simple, 32),
      distanceM,
      elevationGainM: alts.length > 1 ? elevationGainLoss(alts, 2).gain : null,
      startLat: pts[0][0],
      startLng: pts[0][1],
      endLat: pts[pts.length - 1][0],
      endLng: pts[pts.length - 1][1],
      createdFromActivityId: activityId,
    })
    .returning({ id: segments.id });
  await matchActivitiesForSegment(user.id, row.id);
  revalidatePath("/", "layout");
  redirect(`/segments/${row.id}`);
}

export async function deleteSegment(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(segments).where(and(eq(segments.id, id), eq(segments.userId, user.id)));
  revalidatePath("/segments");
  redirect("/segments");
}

export async function renameSegment(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  const name = String(fd.get("name") ?? "").trim();
  if (!z.string().uuid().safeParse(id).success || !name || name.length > 120) return { error: "Invalid name" };
  await db.update(segments).set({ name, updatedAt: new Date() }).where(and(eq(segments.id, id), eq(segments.userId, user.id)));
  revalidatePath(`/segments/${id}`);
  return { ok: "Saved" };
}

export async function rescanSegment(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await matchActivitiesForSegment(user.id, id);
  revalidatePath(`/segments/${id}`);
}
