"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { gear, profiles } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { M_PER_MI, type Units } from "@/lib/format";
import type { FormState } from "./activities";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  kind: z.enum(["shoes", "bike", "other"]),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  isDefaultFor: z.enum(["", "run", "ride", "foot"]).optional(),
});

export async function saveGear(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = schema.safeParse({
    name: fd.get("name"),
    kind: fd.get("kind"),
    brand: fd.get("brand") || undefined,
    model: fd.get("model") || undefined,
    isDefaultFor: fd.get("isDefaultFor") ?? "",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form" };
  const p = await db.select({ u: profiles.units }).from(profiles).where(eq(profiles.userId, user.id)).limit(1);
  const units: Units = p[0]?.u === "imperial" ? "imperial" : "metric";
  const perUnit = units === "imperial" ? M_PER_MI : 1000;
  const initial = Number(fd.get("initial") || 0);
  const retireAt = fd.get("retireAt") ? Number(fd.get("retireAt")) : null;
  if (!Number.isFinite(initial) || initial < 0) return { error: "Starting distance must be a number" };
  if (retireAt !== null && (!Number.isFinite(retireAt) || retireAt <= 0)) return { error: "Reminder distance must be positive" };
  const id = String(fd.get("id") ?? "");
  const values = {
    name: parsed.data.name,
    kind: parsed.data.kind,
    brand: parsed.data.brand ?? null,
    model: parsed.data.model ?? null,
    initialDistanceM: initial * perUnit,
    retireAtM: retireAt ? retireAt * perUnit : null,
    isDefaultFor: parsed.data.isDefaultFor || null,
    updatedAt: new Date(),
  };
  if (values.isDefaultFor) {
    // only one default per sport family
    await db.update(gear).set({ isDefaultFor: null }).where(and(eq(gear.userId, user.id), eq(gear.isDefaultFor, values.isDefaultFor)));
  }
  if (id && z.string().uuid().safeParse(id).success) {
    await db.update(gear).set(values).where(and(eq(gear.id, id), eq(gear.userId, user.id)));
  } else {
    await db.insert(gear).values({ userId: user.id, ...values });
  }
  revalidatePath("/gear");
  return { ok: "Saved" };
}

export async function toggleRetireGear(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  const g = (await db.select().from(gear).where(and(eq(gear.id, id), eq(gear.userId, user.id))).limit(1))[0];
  if (!g) return;
  await db.update(gear).set({ retired: !g.retired, isDefaultFor: g.retired ? g.isDefaultFor : null }).where(eq(gear.id, id));
  revalidatePath("/gear");
}

export async function deleteGear(fd: FormData) {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (!z.string().uuid().safeParse(id).success) return;
  await db.delete(gear).where(and(eq(gear.id, id), eq(gear.userId, user.id)));
  revalidatePath("/gear");
}
