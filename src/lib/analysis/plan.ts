import { predictRaceTime, trainingPaces } from "./vo2";

export type SessionType = "rest" | "easy" | "recovery" | "strides" | "long" | "threshold" | "interval" | "marathon" | "race";

export interface PlanSession {
  date: string;
  type: SessionType;
  title: string;
  km: number;
  description: string;
}

export interface PlanWeek {
  start: string;
  phase: "base" | "build" | "peak" | "taper" | "race";
  km: number;
  sessions: PlanSession[];
}

export interface PlanInput {
  raceDistanceM: number;
  raceDate: string;
  /** first day of the plan (start of the current week) */
  startDate: string;
  /** average weekly running distance (km) over the 4 weeks before the plan */
  currentWeeklyKm: number;
  /** longest single run (km) in the 4 weeks before the plan */
  longestRecentKm: number;
  daysPerWeek: number;
  /** VDOT used for paces (target VDOT if a goal time was given, otherwise current) */
  vdot: number | null;
}

const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function profile(distanceM: number) {
  if (distanceM <= 6000) return { peak: 45, longCap: 14, taperWeeks: 1, kind: "5k" as const };
  if (distanceM <= 12000) return { peak: 55, longCap: 18, taperWeeks: 1, kind: "10k" as const };
  if (distanceM <= 25000) return { peak: 65, longCap: 22, taperWeeks: 2, kind: "half" as const };
  return { peak: 80, longCap: 32, taperWeeks: 3, kind: "marathon" as const };
}

const fmtPace = (mps: number) => {
  const s = Math.round(1000 / mps);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}/km`;
};

/**
 * Periodised race plan:
 *  - weekly volume grows ≤ 8% per week from the athlete's own recent volume, with an
 *    easier (−20%) week every 4th week, capped at a distance-specific peak;
 *  - long run ≈ 28% of the week, capped by race distance;
 *  - intensity follows Daniels' VDOT system (E, M, T, I, R paces);
 *  - taper of 1–3 weeks depending on race distance.
 */
export function generatePlan(input: PlanInput): PlanWeek[] {
  const p = profile(input.raceDistanceM);
  const raceWeekStart = (() => {
    // the plan week that contains the race date
    const days = Math.floor((Date.parse(`${input.raceDate}T00:00:00Z`) - Date.parse(`${input.startDate}T00:00:00Z`)) / 86400000);
    return Math.max(0, Math.floor(days / 7));
  })();
  const totalWeeks = Math.min(30, raceWeekStart + 1);
  const days = Math.min(7, Math.max(3, Math.round(input.daysPerWeek)));
  const paces = input.vdot ? trainingPaces(input.vdot) : null;
  const pace = {
    easy: paces ? `${fmtPace(paces.easy[1])}–${fmtPace(paces.easy[0])}` : "conversational effort",
    marathon: paces ? fmtPace(paces.marathon) : "marathon effort",
    half: input.vdot ? fmtPace(21097.5 / predictRaceTime(input.vdot, 21097.5)!) : "half-marathon effort",
    threshold: paces ? fmtPace(paces.threshold) : "comfortably hard (≈1-hour race effort)",
    interval: paces ? fmtPace(paces.interval) : "hard (≈3K–5K race effort)",
    rep: paces ? fmtPace(paces.repetition) : "fast but relaxed (≈mile race effort)",
  };

  const start = Math.max(10, input.currentWeeklyKm);
  const peak = Math.max(start, Math.min(p.peak, Math.max(start * 1.6, start + 15)));
  const buildWeeks = Math.max(1, totalWeeks - p.taperWeeks - 1);
  const volumes: number[] = [];
  let base = start;
  for (let w = 0; w < totalWeeks; w++) {
    const weeksToRace = totalWeeks - 1 - w;
    if (weeksToRace === 0) {
      volumes.push(Math.max(input.raceDistanceM / 1000 + 6, peak * 0.4));
    } else if (weeksToRace <= p.taperWeeks) {
      const TAPER: Record<number, Record<number, number>> = { 3: { 3: 0.8, 2: 0.7, 1: 0.55 }, 2: { 2: 0.75, 1: 0.6 }, 1: { 1: 0.65 } };
      const f = TAPER[p.taperWeeks][weeksToRace] ?? 0.6;
      volumes.push(peak * f);
    } else if ((w + 1) % 4 === 0 && w < buildWeeks - 1) {
      volumes.push(base * 0.8);
    } else {
      if (w > 0) base = Math.min(peak, base * 1.08);
      volumes.push(base);
    }
  }

  const weeks: PlanWeek[] = [];
  const raceKm = input.raceDistanceM / 1000;
  let lastLong = Math.max(6, input.longestRecentKm);
  for (let w = 0; w < totalWeeks; w++) {
    const ws = addDays(input.startDate, w * 7);
    const weeksToRace = totalWeeks - 1 - w;
    const phase: PlanWeek["phase"] =
      weeksToRace === 0 ? "race" : weeksToRace <= p.taperWeeks ? "taper" : w < buildWeeks * 0.4 && buildWeeks >= 6 ? "base" : weeksToRace <= p.taperWeeks + 3 ? "peak" : "build";
    const vol = Math.round(volumes[w]);
    const sessions: PlanSession[] = [];
    const dayKeys = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
    // running days: long run on the last day of the week, quality on day 2 and 4
    const runDayIdx = ([[1, 3, 6], [1, 3, 5, 6], [0, 1, 3, 4, 6], [0, 1, 2, 3, 4, 6], [0, 1, 2, 3, 4, 5, 6]] as number[][])[days - 3];

    if (phase === "race") {
      const raceIdx = dayKeys.indexOf(input.raceDate);
      for (let i = 0; i < 7; i++) {
        const date = dayKeys[i];
        if (date === input.raceDate) {
          sessions.push({ date, type: "race", title: "Race day", km: Math.round(raceKm * 10) / 10, description: `Race ${raceKm.toFixed(1)} km. Warm up 10–15 min easy with a few strides.` });
        } else if (raceIdx >= 0 && i < raceIdx && runDayIdx.includes(i) && raceIdx - i !== 1) {
          const short = i === raceIdx - 3;
          sessions.push(
            short
              ? { date, type: "threshold", title: "Sharpener", km: 6, description: `2 km easy, 3 × 1 km at ${pace.threshold} with 2 min jog, 1 km easy.` }
              : { date, type: "easy", title: "Easy run", km: 5, description: `5 km at ${pace.easy}.` },
          );
        } else sessions.push({ date, type: "rest", title: i === raceIdx - 1 ? "Rest / 15 min shake-out" : "Rest", km: 0, description: "" });
      }
      weeks.push({ start: ws, phase, km: Math.round(sessions.reduce((a, s) => a + s.km, 0) * 10) / 10, sessions });
      continue;
    }

    const longCap = phase === "taper" ? p.longCap * 0.65 : p.longCap;
    const long = Math.round(Math.min(longCap, Math.max(6, Math.min(vol * 0.3, lastLong + 2))));
    if (phase !== "taper") lastLong = Math.max(lastLong, long);
    const qualityCount = phase === "base" ? 0 : days >= 5 ? 2 : 1;
    let remaining = vol - long;
    const plan: (PlanSession | null)[] = dayKeys.map(() => null);
    // quality sessions
    const qualityDays = [1, 3].filter((d) => runDayIdx.includes(d)).slice(0, qualityCount);
    for (const [qi, d] of qualityDays.entries()) {
      let s: PlanSession;
      if (qi === 0) {
        const reps = phase === "build" ? 3 : phase === "peak" ? 4 : 2;
        const km = 4 + reps * 2;
        s = { date: dayKeys[d], type: "threshold", title: "Threshold", km, description: `2 km easy, ${reps} × 2 km at ${pace.threshold} (≈ 8–10 min each) with 2 min jog, 2 km easy.` };
      } else if (p.kind === "marathon" || p.kind === "half") {
        const mk = p.kind === "marathon" ? (phase === "peak" ? 12 : 8) : phase === "peak" ? 8 : 6;
        s = { date: dayKeys[d], type: "marathon", title: p.kind === "marathon" ? "Marathon pace" : "Steady tempo", km: mk + 4, description: `2 km easy, ${mk} km at ${p.kind === "marathon" ? pace.marathon : pace.half} (${p.kind === "marathon" ? "marathon" : "half-marathon"} race pace), 2 km easy.` };
      } else {
        const reps = phase === "peak" ? 6 : 5;
        s = { date: dayKeys[d], type: "interval", title: "Intervals", km: 4 + reps, description: `2 km easy, ${reps} × 1 km at ${pace.interval} with 3 min jog, 2 km easy.` };
      }
      plan[d] = s;
      remaining -= s.km;
    }
    plan[6] = {
      date: dayKeys[6],
      type: "long",
      title: "Long run",
      km: long,
      description:
        p.kind === "marathon" && phase === "peak"
          ? `${long} km: first ${Math.round(long * 0.6)} km at ${pace.easy}, last ${Math.round(long * 0.4)} km at ${pace.marathon}.`
          : `${long} km at ${pace.easy}.`,
    };
    const easyDays = runDayIdx.filter((d) => plan[d] === null);
    const perEasy = easyDays.length ? Math.max(3, Math.round(remaining / easyDays.length)) : 0;
    easyDays.forEach((d, i) => {
      plan[d] =
        phase === "base" && i === 0
          ? { date: dayKeys[d], type: "strides", title: "Easy + strides", km: perEasy, description: `${perEasy} km at ${pace.easy}, then 6 × 20 s strides at ${pace.rep} with full recovery.` }
          : { date: dayKeys[d], type: "easy", title: "Easy run", km: perEasy, description: `${perEasy} km at ${pace.easy}.` };
    });
    for (let d = 0; d < 7; d++) sessions.push(plan[d] ?? { date: dayKeys[d], type: "rest", title: "Rest or cross-train", km: 0, description: "" });
    weeks.push({ start: ws, phase, km: sessions.reduce((a, s) => a + s.km, 0), sessions });
  }
  return weeks;
}
