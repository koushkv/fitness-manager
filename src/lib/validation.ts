import { z } from "zod";
import { SPORT_KEYS } from "@/lib/analysis/sports";

const MAX_SAMPLES = 250_000;
const nullableNum = z.number().finite().nullable();
const channel = z.array(nullableNum).max(MAX_SAMPLES).optional();

export const sportSchema = z.enum(SPORT_KEYS as [string, ...string[]]);

export const streamsSchema = z
  .object({
    t: z.array(z.number().finite()).max(MAX_SAMPLES),
    lat: channel,
    lng: channel,
    alt: channel,
    hr: channel,
    cad: channel,
    pwr: channel,
    dist: channel,
    spd: channel,
    temp: channel,
  })
  .refine(
    (s) =>
      (["lat", "lng", "alt", "hr", "cad", "pwr", "dist", "spd", "temp"] as const).every(
        (k) => s[k] === undefined || s[k]!.length === s.t.length,
      ),
    { message: "All stream channels must have the same length as t" },
  );

const lapSchema = z.object({
  startOffsetS: z.number().finite(),
  elapsedS: z.number().finite(),
  timerS: nullableNum.optional(),
  distanceM: nullableNum.optional(),
  avgHr: nullableNum.optional(),
  maxHr: nullableNum.optional(),
  avgPower: nullableNum.optional(),
  avgCadence: nullableNum.optional(),
  calories: nullableNum.optional(),
});

export const parsedActivitySchema = z.object({
  sport: sportSchema,
  name: z.string().max(200).nullable().optional(),
  startTime: z.string().datetime({ offset: true }),
  source: z.enum(["gpx", "tcx", "fit", "apple_health", "manual"]),
  sourceFileName: z.string().max(300).nullable().optional(),
  device: z.string().max(200).nullable().optional(),
  externalId: z.string().max(200).nullable().optional(),
  totals: z
    .object({
      elapsedS: nullableNum.optional(),
      timerS: nullableNum.optional(),
      distanceM: nullableNum.optional(),
      calories: nullableNum.optional(),
      ascentM: nullableNum.optional(),
      descentM: nullableNum.optional(),
      avgHr: nullableNum.optional(),
      maxHr: nullableNum.optional(),
    })
    .optional(),
  laps: z.array(lapSchema).max(2000).optional(),
  streams: streamsSchema,
});

export const uploadSchema = z.object({
  activity: parsedActivitySchema,
  overrides: z
    .object({
      name: z.string().trim().max(200).optional(),
      sport: sportSchema.optional(),
      description: z.string().max(5000).optional(),
      rpe: z.number().int().min(1).max(10).nullable().optional(),
      workoutType: z.enum(["race", "long", "workout", "easy"]).nullable().optional(),
    })
    .optional(),
});

export const dailyHealthSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  weightKg: z.number().min(20).max(400).optional(),
  bodyFatPct: z.number().min(1).max(75).optional(),
  restingHr: z.number().min(20).max(150).optional(),
  hrvMs: z.number().min(1).max(500).optional(),
  sleepHours: z.number().min(0).max(24).optional(),
  caloriesIn: z.number().min(0).max(20000).optional(),
  vo2maxReported: z.number().min(10).max(100).optional(),
});

export const bulkHealthSchema = z.object({
  daily: z.array(dailyHealthSchema).max(5000),
  profile: z
    .object({
      birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sex: z.enum(["male", "female"]).optional(),
      heightCm: z.number().min(100).max(250).optional(),
    })
    .optional(),
});
