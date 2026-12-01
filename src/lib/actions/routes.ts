"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { routes } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { encodePolyline, haversine } from "@/lib/analysis/geo";
import type { FormState } from "./activities";

const schema = z.object({
  name: z.string().trim().min(1, "Name the route").max(120),
  sport: z.enum(["run", "ride", "walk", "hike"]),
  waypoints: z
    .array(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]))
    .min(2, "Add at least two points")
    .max(5000),
});

export async function saveRoute(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let wp: unknown;
  try {
    wp = JSON.parse(String(fd.get("waypoints") ?? "[]"));
  } catch {
    return { error: "Invalid route" };
  }
  const parsed = schema.safeParse({ name: fd.get("name"), sport: fd.get("sport"), waypoints: wp });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid route" };
  const { name, sport, waypoints } = parsed.data;
  let distanceM = 0;
  for (let i = 1; i < waypoints.length; i++) distanceM += haversine(waypoints[i - 1][0], waypoints[i - 1][1], waypoints[i][0], waypoints[i][1]);
  await db.insert(routes).values({ userId: user.id, name, sport, waypoints, polyline: encodePolyline(waypoints), distanceM });
  revalidatePath("/routes");
  return { ok: "Route saved" };
}

export async function deleteRoute(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(routes).where(and(eq(routes.id, id), eq(routes.userId, user.id)));
  revalidatePath("/routes");
}
