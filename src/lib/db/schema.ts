import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type {
  BestEffort,
  Fingerprint,
  HrHistogram,
  ParsedLap,
  PowerCurve,
  PowerHistogram,
  Split,
  SteadyWindow,
  Streams,
} from "../analysis/types";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text("name").notNull(),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** sha256(token) – the raw token only lives in the user's cookie */
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const authAttempts = pgTable("auth_attempts", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  birthDate: date("birth_date"),
  sex: text("sex"), // 'male' | 'female'
  heightCm: real("height_cm"),
  weightKg: real("weight_kg"),
  maxHr: smallint("max_hr"),
  restingHr: smallint("resting_hr"),
  lthr: smallint("lthr"),
  ftp: smallint("ftp"),
  /** Running threshold pace in seconds per km */
  thresholdPaceSPerKm: real("threshold_pace_s_per_km"),
  hrZoneMethod: text("hr_zone_method").notNull().default("max"),
  customHrZones: jsonb("custom_hr_zones").$type<number[] | null>(),
  units: text("units").notNull().default("metric"), // 'metric' | 'imperial'
  timezone: text("timezone").notNull().default("UTC"),
  weekStartsOn: smallint("week_starts_on").notNull().default(1), // 0 Sunday, 1 Monday
  ...timestamps,
});

export const gear = pgTable(
  "gear",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("shoes"), // shoes | bike | other
    brand: text("brand"),
    model: text("model"),
    initialDistanceM: doublePrecision("initial_distance_m").notNull().default(0),
    retireAtM: doublePrecision("retire_at_m"),
    retired: boolean("retired").notNull().default(false),
    isDefaultFor: text("is_default_for"), // sport family it defaults to
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [index("gear_user_idx").on(t.userId)],
);

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    sport: text("sport").notNull(),
    workoutType: text("workout_type"), // race | long | workout | easy | null
    startTime: timestamp("start_time", { withTimezone: true }).notNull(),
    elapsedS: integer("elapsed_s").notNull(),
    movingS: integer("moving_s").notNull(),
    distanceM: doublePrecision("distance_m").notNull().default(0),
    elevationGainM: real("elevation_gain_m"),
    elevationLossM: real("elevation_loss_m"),
    avgSpeed: doublePrecision("avg_speed"),
    maxSpeed: doublePrecision("max_speed"),
    gapSpeed: doublePrecision("gap_speed"),
    ngpSpeed: doublePrecision("ngp_speed"),
    avgHr: real("avg_hr"),
    maxHr: real("max_hr"),
    avgCadence: real("avg_cadence"),
    maxCadence: real("max_cadence"),
    avgPower: real("avg_power"),
    maxPower: real("max_power"),
    normalizedPower: real("normalized_power"),
    avgTemp: real("avg_temp"),
    deviceCalories: real("device_calories"),
    rpe: smallint("rpe"),
    decouplingPct: real("decoupling_pct"),
    efficiencyFactor: real("efficiency_factor"),
    hasGps: boolean("has_gps").notNull().default(false),
    startLat: doublePrecision("start_lat"),
    startLng: doublePrecision("start_lng"),
    endLat: doublePrecision("end_lat"),
    endLng: doublePrecision("end_lng"),
    polyline: text("polyline"),
    fingerprint: jsonb("fingerprint").$type<Fingerprint | null>(),
    hrHistogram: jsonb("hr_histogram").$type<HrHistogram | null>(),
    powerHistogram: jsonb("power_histogram").$type<PowerHistogram | null>(),
    powerCurve: jsonb("power_curve").$type<PowerCurve | null>(),
    steadyWindows: jsonb("steady_windows").$type<SteadyWindow[] | null>(),
    splitsMetric: jsonb("splits_metric").$type<Split[] | null>(),
    splitsImperial: jsonb("splits_imperial").$type<Split[] | null>(),
    laps: jsonb("laps").$type<ParsedLap[] | null>(),
    source: text("source").notNull(), // gpx | tcx | fit | apple_health | manual
    sourceFileName: text("source_file_name"),
    device: text("device"),
    externalId: text("external_id"),
    gearId: uuid("gear_id").references(() => gear.id, { onDelete: "set null" }),
    trainer: boolean("trainer").notNull().default(false),
    privateNotes: text("private_notes"),
    ...timestamps,
  },
  (t) => [
    index("activities_user_start_idx").on(t.userId, t.startTime),
    index("activities_user_sport_idx").on(t.userId, t.sport),
    uniqueIndex("activities_user_external_idx").on(t.userId, t.externalId),
  ],
);

export const activityStreams = pgTable("activity_streams", {
  activityId: uuid("activity_id")
    .primaryKey()
    .references(() => activities.id, { onDelete: "cascade" }),
  data: jsonb("data").$type<Streams>().notNull(),
});

export const bestEfforts = pgTable(
  "best_efforts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    effortKey: text("effort_key").notNull(),
    distanceM: doublePrecision("distance_m").notNull(),
    elapsedS: real("elapsed_s").notNull(),
    startOffsetS: integer("start_offset_s").notNull(),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("best_efforts_user_key_idx").on(t.userId, t.effortKey, t.elapsedS),
    index("best_efforts_activity_idx").on(t.activityId),
  ],
);

export type BestEffortRow = typeof bestEfforts.$inferSelect;
export type { BestEffort };

export const strengthSets = pgTable(
  "strength_sets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    exercise: text("exercise").notNull(),
    setIndex: smallint("set_index").notNull(),
    reps: smallint("reps").notNull(),
    /** external load in kg (for bodyweight movements: added load) */
    weightKg: real("weight_kg").notNull().default(0),
    rpe: real("rpe"),
    isWarmup: boolean("is_warmup").notNull().default(false),
    performedAt: timestamp("performed_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("strength_sets_user_ex_idx").on(t.userId, t.exercise, t.performedAt),
    index("strength_sets_activity_idx").on(t.activityId),
  ],
);

export const bodyMetrics = pgTable(
  "body_metrics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    weightKg: real("weight_kg"),
    bodyFatPct: real("body_fat_pct"),
    restingHr: real("resting_hr"),
    hrvMs: real("hrv_ms"),
    sleepHours: real("sleep_hours"),
    caloriesIn: real("calories_in"),
    /** VO2max reported by a device (e.g. Apple Watch) */
    vo2maxReported: real("vo2max_reported"),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [uniqueIndex("body_metrics_user_date_idx").on(t.userId, t.date)],
);

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sportGroup: text("sport_group").notNull().default("all"),
    metric: text("metric").notNull(), // distance | time | elevation | count
    period: text("period").notNull(), // week | month | year
    target: doublePrecision("target").notNull(),
    ...timestamps,
  },
  (t) => [index("goals_user_idx").on(t.userId)],
);

/** Long-term targets used by the predictions page. */
export const targets = pgTable(
  "targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // vo2max | weight | race | strength | fitness
    exercise: text("exercise"),
    distanceM: doublePrecision("distance_m"),
    targetValue: doublePrecision("target_value").notNull(),
    targetDate: date("target_date"),
    ...timestamps,
  },
  (t) => [index("targets_user_idx").on(t.userId)],
);

export const routes = pgTable(
  "routes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sport: text("sport").notNull().default("run"),
    polyline: text("polyline").notNull(),
    distanceM: doublePrecision("distance_m").notNull(),
    waypoints: jsonb("waypoints").$type<[number, number][]>().notNull(),
    ...timestamps,
  },
  (t) => [index("routes_user_idx").on(t.userId)],
);

export const segments = pgTable(
  "segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sportFamily: text("sport_family").notNull(),
    polyline: text("polyline").notNull(),
    fingerprint: jsonb("fingerprint").$type<Fingerprint>().notNull(),
    distanceM: doublePrecision("distance_m").notNull(),
    elevationGainM: real("elevation_gain_m"),
    startLat: doublePrecision("start_lat").notNull(),
    startLng: doublePrecision("start_lng").notNull(),
    endLat: doublePrecision("end_lat").notNull(),
    endLng: doublePrecision("end_lng").notNull(),
    createdFromActivityId: uuid("created_from_activity_id"),
    ...timestamps,
  },
  (t) => [index("segments_user_idx").on(t.userId)],
);

export const segmentEfforts = pgTable(
  "segment_efforts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    segmentId: uuid("segment_id")
      .notNull()
      .references(() => segments.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    elapsedS: real("elapsed_s").notNull(),
    startOffsetS: integer("start_offset_s").notNull(),
    avgHr: real("avg_hr"),
    avgPower: real("avg_power"),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("segment_efforts_segment_idx").on(t.segmentId, t.elapsedS),
    index("segment_efforts_activity_idx").on(t.activityId),
    uniqueIndex("segment_efforts_unique_idx").on(t.segmentId, t.activityId, t.startOffsetS),
  ],
);

export type User = typeof users.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
export type Gear = typeof gear.$inferSelect;
export type BodyMetric = typeof bodyMetrics.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type Target = typeof targets.$inferSelect;
export type StrengthSet = typeof strengthSets.$inferSelect;
export type Segment = typeof segments.$inferSelect;
export type Route = typeof routes.$inferSelect;

/** Personal access tokens for automatic sync (e.g. Health Auto Export, Apple Shortcuts). */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** sha256 of the token; the token itself is shown once and never stored */
    tokenHash: text("token_hash").notNull(),
    /** first characters of the token, for recognising it in the UI */
    prefix: text("prefix").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("api_tokens_hash_idx").on(t.tokenHash), index("api_tokens_user_idx").on(t.userId)],
);

/** One row per sync request received, for the sync status page. */
export const syncEvents = pgTable(
  "sync_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenId: uuid("token_id").references(() => apiTokens.id, { onDelete: "set null" }),
    source: text("source").notNull(), // health_auto_export | shortcut
    automation: text("automation"),
    status: text("status").notNull(), // ok | partial | error
    workoutsReceived: integer("workouts_received").notNull().default(0),
    workoutsCreated: integer("workouts_created").notNull().default(0),
    workoutsDuplicate: integer("workouts_duplicate").notNull().default(0),
    daysOfMetrics: integer("days_of_metrics").notNull().default(0),
    bytes: integer("bytes").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    messages: jsonb("messages").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sync_events_user_created_idx").on(t.userId, t.createdAt)],
);

export type ApiToken = typeof apiTokens.$inferSelect;
export type SyncEvent = typeof syncEvents.$inferSelect;
