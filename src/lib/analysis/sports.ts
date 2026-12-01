/**
 * Sport catalogue. `family` drives which analyses apply:
 *  - run:   pace, GAP, running best efforts, VDOT/VO2max, rTSS
 *  - ride:  speed, power curve, TSS
 *  - foot:  walking / hiking (pace, no race predictions)
 *  - swim, strength, other: duration based
 */
export const SPORTS = {
  run: { label: "Run", family: "run", gps: true, icon: "run" },
  trail_run: { label: "Trail Run", family: "run", gps: true, icon: "run" },
  treadmill: { label: "Treadmill Run", family: "run", gps: false, icon: "run" },
  walk: { label: "Walk", family: "foot", gps: true, icon: "walk" },
  hike: { label: "Hike", family: "foot", gps: true, icon: "hike" },
  ride: { label: "Ride", family: "ride", gps: true, icon: "ride" },
  mtb: { label: "Mountain Bike Ride", family: "ride", gps: true, icon: "ride" },
  gravel_ride: { label: "Gravel Ride", family: "ride", gps: true, icon: "ride" },
  virtual_ride: { label: "Indoor / Virtual Ride", family: "ride", gps: false, icon: "ride" },
  ebike: { label: "E-Bike Ride", family: "ride", gps: true, icon: "ride" },
  swim: { label: "Swim", family: "swim", gps: false, icon: "swim" },
  open_water_swim: { label: "Open Water Swim", family: "swim", gps: true, icon: "swim" },
  row: { label: "Rowing", family: "other", gps: false, icon: "row" },
  elliptical: { label: "Elliptical", family: "other", gps: false, icon: "workout" },
  stair: { label: "Stair Stepper", family: "other", gps: false, icon: "workout" },
  strength: { label: "Strength Training", family: "strength", gps: false, icon: "strength" },
  hiit: { label: "HIIT", family: "other", gps: false, icon: "workout" },
  crossfit: { label: "CrossFit", family: "other", gps: false, icon: "workout" },
  yoga: { label: "Yoga", family: "other", gps: false, icon: "yoga" },
  pilates: { label: "Pilates", family: "other", gps: false, icon: "yoga" },
  ski: { label: "Ski", family: "other", gps: true, icon: "workout" },
  workout: { label: "Workout", family: "other", gps: false, icon: "workout" },
  other: { label: "Other", family: "other", gps: false, icon: "workout" },
} as const;

export type Sport = keyof typeof SPORTS;
export type SportFamily = (typeof SPORTS)[Sport]["family"];

export const SPORT_KEYS = Object.keys(SPORTS) as Sport[];

export function isSport(value: unknown): value is Sport {
  return typeof value === "string" && value in SPORTS;
}

export function sportFamily(sport: Sport): SportFamily {
  return SPORTS[sport]?.family ?? "other";
}

export function sportLabel(sport: string): string {
  return isSport(sport) ? SPORTS[sport].label : "Activity";
}

/** Minimum speed (m/s) that counts as "moving" for moving-time computation. */
export function movingSpeedThreshold(sport: Sport): number {
  switch (sportFamily(sport)) {
    case "ride":
      return 1.0; // 3.6 km/h
    case "run":
      return 0.8;
    case "foot":
      return 0.3;
    case "swim":
      return 0.1;
    default:
      return 0.3;
  }
}

/** Speeds above this (m/s) between consecutive GPS points are treated as GPS glitches. */
export function maxPlausibleSpeed(sport: Sport): number {
  switch (sportFamily(sport)) {
    case "ride":
      return 35; // 126 km/h
    case "run":
      return 12.5; // faster than world-record sprint
    case "foot":
      return 8;
    case "swim":
      return 4;
    default:
      return 40;
  }
}

/** Sports for which pace (time per distance) is the natural display, vs speed. */
export function usesPace(sport: Sport): boolean {
  const f = sportFamily(sport);
  return f === "run" || f === "foot" || f === "swim";
}

export const SPORT_GROUPS: { key: string; label: string; sports: Sport[] }[] = [
  { key: "run", label: "Run", sports: ["run", "trail_run", "treadmill"] },
  { key: "ride", label: "Ride", sports: ["ride", "mtb", "gravel_ride", "virtual_ride", "ebike"] },
  { key: "foot", label: "Walk & Hike", sports: ["walk", "hike"] },
  { key: "swim", label: "Swim", sports: ["swim", "open_water_swim"] },
  { key: "strength", label: "Strength", sports: ["strength"] },
  {
    key: "other",
    label: "Other",
    sports: ["row", "elliptical", "stair", "hiit", "crossfit", "yoga", "pilates", "ski", "workout", "other"],
  },
];

export function sportsInGroup(group: string): Sport[] | null {
  if (!group || group === "all") return null;
  return SPORT_GROUPS.find((g) => g.key === group)?.sports ?? null;
}

/**
 * Approximate MET values from the 2024 Adult Compendium of Physical Activities
 * (Herrmann et al.). Used only as a last-resort calorie estimate when an
 * activity has no device calories, no heart rate, and no power.
 */
export const SPORT_MET: Record<Sport, number> = {
  run: 9.8,
  trail_run: 9.0,
  treadmill: 9.8,
  walk: 3.5,
  hike: 6.0,
  ride: 7.5,
  mtb: 8.5,
  gravel_ride: 8.0,
  virtual_ride: 6.8,
  ebike: 4.0,
  swim: 7.0,
  open_water_swim: 7.0,
  row: 7.0,
  elliptical: 5.0,
  stair: 8.8,
  strength: 3.5,
  hiit: 8.0,
  crossfit: 8.0,
  yoga: 2.5,
  pilates: 3.0,
  ski: 7.0,
  workout: 5.0,
  other: 4.0,
};
