/**
 * Estimated one-repetition maximum.
 * Epley (1985): w × (1 + r/30); Brzycki (1993): w × 36 / (37 − r).
 * For 2–10 reps we average both (they bracket each other); above 12 reps the
 * estimates become unreliable and are flagged.
 */
export function estimate1RM(weight: number, reps: number): { value: number; reliable: boolean } | null {
  if (!(weight > 0) || !(reps >= 1)) return null;
  if (reps === 1) return { value: weight, reliable: true };
  const epley = weight * (1 + reps / 30);
  if (reps >= 37) return { value: epley, reliable: false };
  const brzycki = (weight * 36) / (37 - reps);
  const value = reps <= 10 ? (epley + brzycki) / 2 : epley;
  return { value, reliable: reps <= 12 };
}

/** Weight that should be achievable for `reps` given a 1RM (inverse Epley/Brzycki average). */
export function weightForReps(oneRm: number, reps: number): number {
  if (reps <= 1) return oneRm;
  const epley = oneRm / (1 + reps / 30);
  const brzycki = (oneRm * (37 - reps)) / 36;
  return reps <= 10 ? (epley + brzycki) / 2 : epley;
}

export interface ExerciseDef {
  name: string;
  group: "chest" | "back" | "legs" | "shoulders" | "arms" | "core" | "full_body";
  bodyweight?: boolean;
}

export const EXERCISES: ExerciseDef[] = [
  { name: "Back Squat", group: "legs" },
  { name: "Front Squat", group: "legs" },
  { name: "Deadlift", group: "back" },
  { name: "Romanian Deadlift", group: "legs" },
  { name: "Trap Bar Deadlift", group: "legs" },
  { name: "Bench Press", group: "chest" },
  { name: "Incline Bench Press", group: "chest" },
  { name: "Dumbbell Bench Press", group: "chest" },
  { name: "Overhead Press", group: "shoulders" },
  { name: "Dumbbell Shoulder Press", group: "shoulders" },
  { name: "Barbell Row", group: "back" },
  { name: "Dumbbell Row", group: "back" },
  { name: "Pull-up", group: "back", bodyweight: true },
  { name: "Chin-up", group: "back", bodyweight: true },
  { name: "Lat Pulldown", group: "back" },
  { name: "Seated Cable Row", group: "back" },
  { name: "Dip", group: "chest", bodyweight: true },
  { name: "Push-up", group: "chest", bodyweight: true },
  { name: "Leg Press", group: "legs" },
  { name: "Lunge", group: "legs" },
  { name: "Bulgarian Split Squat", group: "legs" },
  { name: "Hip Thrust", group: "legs" },
  { name: "Leg Curl", group: "legs" },
  { name: "Leg Extension", group: "legs" },
  { name: "Calf Raise", group: "legs" },
  { name: "Biceps Curl", group: "arms" },
  { name: "Triceps Extension", group: "arms" },
  { name: "Lateral Raise", group: "shoulders" },
  { name: "Face Pull", group: "shoulders" },
  { name: "Plank", group: "core", bodyweight: true },
  { name: "Hanging Leg Raise", group: "core", bodyweight: true },
  { name: "Kettlebell Swing", group: "full_body" },
  { name: "Clean", group: "full_body" },
  { name: "Snatch", group: "full_body" },
];

export function exerciseGroup(name: string): ExerciseDef["group"] | "other" {
  return EXERCISES.find((e) => e.name.toLowerCase() === name.toLowerCase())?.group ?? "other";
}
