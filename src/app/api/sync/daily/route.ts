import { z } from "zod";
import { getProfile } from "@/lib/auth/dal";
import { localDateKey } from "@/lib/format";
import type { DailyHealth } from "@/lib/parsers/healthTypes";
import { applySync, authenticateSync, logSync, readSyncBody, SyncError, syncErrorResponse, syncResponse } from "@/lib/server/sync";

export const maxDuration = 30;

/** Numbers from Apple Shortcuts often arrive as strings ("80.2", "80,2", "80.2 kg"). */
const loose = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((v) => {
    if (v === null || v === undefined || v === "") return undefined;
    const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").replace(/[^0-9.+-eE]/g, ""));
    return Number.isFinite(n) ? n : undefined;
  });

const daySchema = z.object({
  date: z
    .string()
    .optional()
    .transform((s) => (s ? s.slice(0, 10) : undefined))
    .refine((s) => s === undefined || /^\d{4}-\d{2}-\d{2}$/.test(s), "date must be YYYY-MM-DD"),
  weight: loose,
  weightUnit: z.string().optional(),
  bodyFat: loose,
  restingHeartRate: loose,
  hrv: loose,
  vo2max: loose,
  sleepHours: loose,
  dietaryEnergy: loose,
});

const bodySchema = z.union([daySchema, z.object({ days: z.array(daySchema).max(400) })]);

/**
 * Minimal daily-metrics endpoint designed for a personal Apple Shortcut
 * ("Find Health Samples" → "Get Contents of URL"). Every field is optional.
 */
export async function POST(req: Request) {
  const started = Date.now();
  let auth: { userId: string; tokenId: string } | null = null;
  let bytes = 0;
  try {
    auth = await authenticateSync(req);
    const body = await readSyncBody(req);
    bytes = body.bytes;
    const parsed = bodySchema.safeParse(body.json);
    if (!parsed.success) throw new SyncError(400, parsed.error.issues[0]?.message ?? "Invalid body");
    const profile = await getProfile(auth.userId);
    const today = localDateKey(new Date(), profile.timezone);
    const items = "days" in parsed.data ? parsed.data.days : [parsed.data];
    const messages: string[] = [];
    const daily: DailyHealth[] = [];
    for (const d of items) {
      const out: DailyHealth = { date: d.date ?? today };
      if (d.weight !== undefined) {
        const unit = (d.weightUnit ?? "kg").toLowerCase();
        const kg = unit.startsWith("lb") ? d.weight * 0.45359237 : unit === "st" ? d.weight * 6.35029318 : d.weight;
        if (kg > 20 && kg < 400) out.weightKg = Math.round(kg * 100) / 100;
        else messages.push(`Ignored weight ${d.weight} ${unit}`);
      }
      if (d.bodyFat !== undefined) {
        const pct = d.bodyFat <= 1 ? d.bodyFat * 100 : d.bodyFat;
        if (pct > 2 && pct < 70) out.bodyFatPct = Math.round(pct * 10) / 10;
      }
      if (d.restingHeartRate !== undefined && d.restingHeartRate > 20 && d.restingHeartRate < 150) out.restingHr = d.restingHeartRate;
      if (d.hrv !== undefined && d.hrv > 0 && d.hrv < 400) out.hrvMs = d.hrv;
      if (d.vo2max !== undefined && d.vo2max > 10 && d.vo2max < 100) out.vo2maxReported = d.vo2max;
      if (d.sleepHours !== undefined && d.sleepHours > 0 && d.sleepHours < 20) out.sleepHours = d.sleepHours;
      if (d.dietaryEnergy !== undefined && d.dietaryEnergy >= 0 && d.dietaryEnergy < 20000) out.caloriesIn = Math.round(d.dietaryEnergy);
      if (Object.keys(out).length > 1) daily.push(out);
    }
    if (!daily.length) throw new SyncError(400, "No recognised values. Send e.g. {\"weight\": 80.2, \"restingHeartRate\": 52}");
    const outcome = await applySync(auth.userId, { workouts: [], daily }, started);
    outcome.messages.push(...messages);
    await logSync({ userId: auth.userId, tokenId: auth.tokenId, source: "shortcut", automation: req.headers.get("user-agent"), outcome, bytes, started });
    return syncResponse(outcome);
  } catch (e) {
    if (auth)
      await logSync({ userId: auth.userId, tokenId: auth.tokenId, source: "shortcut", automation: null, outcome: null, bytes, started, error: e instanceof Error ? e.message : "error" }).catch(() => {});
    return syncErrorResponse(e);
  }
}
