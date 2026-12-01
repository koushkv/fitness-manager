"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { activities, bodyMetrics, gear, goals, profiles, routes, segments, targets, users } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { destroyOtherSessions, destroySession } from "@/lib/auth/session";
import { M_PER_MI, parseDuration, safeTz, toKg, type Units } from "@/lib/format";
import type { FormState } from "./activities";

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim().replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export async function updateProfile(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const units: Units = fd.get("units") === "imperial" ? "imperial" : "metric";
  const name = String(fd.get("name") ?? "").trim();
  if (!name || name.length > 80) return { error: "Enter your name" };
  const birthDate = String(fd.get("birthDate") ?? "").trim() || null;
  if (birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return { error: "Invalid date of birth" };
  const sex = fd.get("sex") === "male" || fd.get("sex") === "female" ? String(fd.get("sex")) : null;
  const tz = safeTz(String(fd.get("timezone") ?? "UTC"));
  const weekStartsOn = fd.get("weekStartsOn") === "0" ? 0 : 1;

  const heightIn = num(fd.get("height"));
  const weightIn = num(fd.get("weight"));
  const maxHr = num(fd.get("maxHr"));
  const restingHr = num(fd.get("restingHr"));
  const lthr = num(fd.get("lthr"));
  const ftp = num(fd.get("ftp"));
  for (const [label, v] of [
    ["Height", heightIn],
    ["Weight", weightIn],
    ["Max HR", maxHr],
    ["Resting HR", restingHr],
    ["LTHR", lthr],
    ["FTP", ftp],
  ] as const)
    if (Number.isNaN(v)) return { error: `${label} must be a number` };
  const heightCm = heightIn === null ? null : units === "imperial" ? heightIn * 2.54 : heightIn;
  const weightKg = weightIn === null ? null : toKg(weightIn, units);
  if (heightCm !== null && (heightCm < 100 || heightCm > 250)) return { error: "Height looks wrong" };
  if (weightKg !== null && (weightKg < 25 || weightKg > 350)) return { error: "Weight looks wrong" };
  if (maxHr !== null && (maxHr < 100 || maxHr > 240)) return { error: "Max HR should be between 100 and 240" };
  if (restingHr !== null && (restingHr < 25 || restingHr > 120)) return { error: "Resting HR should be between 25 and 120" };
  if (maxHr !== null && restingHr !== null && restingHr >= maxHr) return { error: "Resting HR must be below max HR" };
  if (lthr !== null && (lthr < 90 || lthr > 230)) return { error: "LTHR looks wrong" };
  if (ftp !== null && (ftp < 30 || ftp > 600)) return { error: "FTP should be between 30 and 600 W" };

  const paceStr = String(fd.get("thresholdPace") ?? "").trim();
  let thresholdPaceSPerKm: number | null = null;
  if (paceStr) {
    const s = parseDuration(paceStr);
    if (!s || s < 120 || s > 900 * (units === "imperial" ? 1.61 : 1)) return { error: "Threshold pace should look like 4:30" };
    thresholdPaceSPerKm = units === "imperial" ? s / (M_PER_MI / 1000) : s;
  }
  const method = ["max", "hrr", "lthr", "custom"].includes(String(fd.get("hrZoneMethod"))) ? String(fd.get("hrZoneMethod")) : "max";
  let customHrZones: number[] | null = null;
  if (method === "custom") {
    const vals = [1, 2, 3, 4].map((i) => num(fd.get(`z${i}`)));
    if (vals.some((v) => v === null || Number.isNaN(v))) return { error: "Enter upper limits for zones 1–4" };
    const v = vals as number[];
    if (!(v[0] < v[1] && v[1] < v[2] && v[2] < v[3])) return { error: "Zone limits must increase" };
    customHrZones = v.map(Math.round);
  }
  if (method === "hrr" && (restingHr === null || maxHr === null)) return { error: "Heart-rate reserve zones need max and resting HR" };
  if (method === "lthr" && lthr === null) return { error: "LTHR zones need your lactate threshold heart rate" };

  await db.update(users).set({ name, updatedAt: new Date() }).where(eq(users.id, user.id));
  await db
    .insert(profiles)
    .values({ userId: user.id })
    .onConflictDoNothing();
  await db
    .update(profiles)
    .set({
      birthDate,
      sex,
      heightCm,
      weightKg,
      maxHr: maxHr === null ? null : Math.round(maxHr),
      restingHr: restingHr === null ? null : Math.round(restingHr),
      lthr: lthr === null ? null : Math.round(lthr),
      ftp: ftp === null ? null : Math.round(ftp),
      thresholdPaceSPerKm,
      hrZoneMethod: method,
      customHrZones,
      units,
      timezone: tz,
      weekStartsOn,
      updatedAt: new Date(),
    })
    .where(eq(profiles.userId, user.id));
  revalidatePath("/", "layout");
  return { ok: "Settings saved. All analyses now use these values." };
}

export async function changePassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const current = String(fd.get("current") ?? "");
  const next = String(fd.get("next") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  if (next.length < 10) return { error: "New password must be at least 10 characters" };
  if (next.length > 200) return { error: "Password is too long" };
  if (next !== confirm) return { error: "New passwords do not match" };
  const row = (await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1))[0];
  if (!row || !(await verifyPassword(current, row.hash))) return { error: "Current password is incorrect" };
  await db.update(users).set({ passwordHash: await hashPassword(next), updatedAt: new Date() }).where(eq(users.id, user.id));
  await destroyOtherSessions(user.id);
  return { ok: "Password changed. Other devices have been signed out." };
}

export async function signOutOtherDevices() {
  const user = await requireUser();
  await destroyOtherSessions(user.id);
  revalidatePath("/settings");
}

const deleteSchema = z.object({ confirm: z.literal("DELETE") });

/** Removes all training data but keeps the login. */
export async function deleteAllData(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!deleteSchema.safeParse({ confirm: fd.get("confirm") }).success) return { error: 'Type DELETE to confirm' };
  await db.delete(activities).where(eq(activities.userId, user.id));
  await db.delete(bodyMetrics).where(eq(bodyMetrics.userId, user.id));
  await db.delete(goals).where(eq(goals.userId, user.id));
  await db.delete(targets).where(eq(targets.userId, user.id));
  await db.delete(segments).where(eq(segments.userId, user.id));
  await db.delete(routes).where(eq(routes.userId, user.id));
  await db.delete(gear).where(eq(gear.userId, user.id));
  revalidatePath("/", "layout");
  return { ok: "All training data deleted." };
}

/** Deletes the owner login and every row of data. The app returns to first-run setup. */
export async function deleteAccount(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!deleteSchema.safeParse({ confirm: fd.get("confirm") }).success) return { error: 'Type DELETE to confirm' };
  const pw = String(fd.get("password") ?? "");
  const row = (await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1))[0];
  if (!row || !(await verifyPassword(pw, row.hash))) return { error: "Password is incorrect" };
  await destroySession();
  await db.delete(users).where(eq(users.id, user.id));
  redirect("/register");
}
