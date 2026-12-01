export type Units = "metric" | "imperial";

export const M_PER_MI = 1609.344;
export const M_PER_FT = 0.3048;
export const KG_PER_LB = 0.45359237;

export function formatDuration(seconds: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "–";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (opts.compact) {
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${sec.toString().padStart(2, "0")}s`;
    return `${sec}s`;
  }
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`;
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

/** Hours with one decimal, e.g. "5.4h" */
export function formatHours(seconds: number): string {
  const h = seconds / 3600;
  return h >= 10 ? `${Math.round(h)}h` : `${h.toFixed(1)}h`;
}

export function distanceValue(m: number, units: Units): number {
  return units === "imperial" ? m / M_PER_MI : m / 1000;
}

export function distanceUnit(units: Units): string {
  return units === "imperial" ? "mi" : "km";
}

export function formatDistance(m: number | null | undefined, units: Units, digits = 2): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "–";
  const v = distanceValue(m, units);
  return `${v.toFixed(v >= 100 ? 1 : digits)} ${distanceUnit(units)}`;
}

export function formatElevation(m: number | null | undefined, units: Units): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return "–";
  return units === "imperial" ? `${Math.round(m / M_PER_FT).toLocaleString()} ft` : `${Math.round(m).toLocaleString()} m`;
}

export function elevationValue(m: number, units: Units): number {
  return units === "imperial" ? m / M_PER_FT : m;
}

export function elevationUnit(units: Units): string {
  return units === "imperial" ? "ft" : "m";
}

/** Pace from speed (m/s) as mm:ss per km or mile. */
export function formatPace(speed: number | null | undefined, units: Units, withUnit = true): string {
  if (!speed || !Number.isFinite(speed) || speed <= 0.05) return "–";
  const secPer = (units === "imperial" ? M_PER_MI : 1000) / speed;
  if (secPer > 3600) return "–";
  const m = Math.floor(secPer / 60);
  let s = Math.round(secPer % 60);
  let mm = m;
  if (s === 60) {
    mm += 1;
    s = 0;
  }
  return `${mm}:${s.toString().padStart(2, "0")}${withUnit ? ` /${distanceUnit(units)}` : ""}`;
}

export function paceSeconds(speed: number, units: Units): number {
  return (units === "imperial" ? M_PER_MI : 1000) / speed;
}

/** Swim pace per 100 m / 100 yd */
export function formatSwimPace(speed: number | null | undefined, units: Units): string {
  if (!speed || speed <= 0) return "–";
  const per = units === "imperial" ? 91.44 : 100;
  return `${formatDuration(per / speed)} /100${units === "imperial" ? "yd" : "m"}`;
}

export function speedValue(mps: number, units: Units): number {
  return units === "imperial" ? (mps * 3600) / M_PER_MI : mps * 3.6;
}

export function speedUnit(units: Units): string {
  return units === "imperial" ? "mph" : "km/h";
}

export function formatSpeed(mps: number | null | undefined, units: Units): string {
  if (!mps || !Number.isFinite(mps)) return "–";
  return `${speedValue(mps, units).toFixed(1)} ${speedUnit(units)}`;
}

export function weightValue(kg: number, units: Units): number {
  return units === "imperial" ? kg / KG_PER_LB : kg;
}

export function weightUnit(units: Units): string {
  return units === "imperial" ? "lb" : "kg";
}

export function formatWeight(kg: number | null | undefined, units: Units, digits = 1): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg)) return "–";
  return `${weightValue(kg, units).toFixed(digits)} ${weightUnit(units)}`;
}

export function toKg(value: number, units: Units): number {
  return units === "imperial" ? value * KG_PER_LB : value;
}

export function formatNumber(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return v.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatTemp(c: number | null | undefined, units: Units): string {
  if (c === null || c === undefined) return "–";
  return units === "imperial" ? `${Math.round((c * 9) / 5 + 32)}°F` : `${Math.round(c)}°C`;
}

/** Parse "mm:ss" or "h:mm:ss" (or plain seconds) into seconds. */
export function parseDuration(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(":").map((p) => p.trim());
  if (parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.length === 2) return nums[0] * 60 + nums[1];
  if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
  return null;
}

// ---------- dates in the user's time zone ---------------------------------

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string, opts: Intl.DateTimeFormatOptions, key: string) {
  const k = `${tz}|${key}`;
  let f = dtfCache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: safeTz(tz), ...opts });
    dtfCache.set(k, f);
  }
  return f;
}

export function safeTz(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** YYYY-MM-DD of an instant in the given time zone. */
export function localDateKey(date: Date, tz: string): string {
  const parts = dtf(tz, { year: "numeric", month: "2-digit", day: "2-digit" }, "ymd").formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function formatDate(date: Date | string, tz: string, style: "short" | "long" | "weekday" = "long"): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (style === "short") return dtf(tz, { month: "short", day: "numeric", year: "numeric" }, "short").format(d);
  if (style === "weekday")
    return dtf(tz, { weekday: "short", month: "short", day: "numeric" }, "weekday").format(d);
  return dtf(tz, { weekday: "long", month: "long", day: "numeric", year: "numeric" }, "long").format(d);
}

export function formatTime(date: Date | string, tz: string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return dtf(tz, { hour: "numeric", minute: "2-digit" }, "time").format(d);
}

export function formatDateTime(date: Date | string, tz: string): string {
  return `${formatDate(date, tz, "long")} at ${formatTime(date, tz)}`;
}

/** Date-only key arithmetic (UTC-based, safe for YYYY-MM-DD). */
export function addDays(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayOfWeek(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

/** Start of the week (YYYY-MM-DD) containing `key`. */
export function weekStart(key: string, weekStartsOn: number): string {
  const dow = dayOfWeek(key);
  const diff = (dow - weekStartsOn + 7) % 7;
  return addDays(key, -diff);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function monthKey(key: string): string {
  return key.slice(0, 7);
}

/**
 * Convert a wall-clock local date/time in a time zone into a UTC Date.
 * (Used for manual entries typed in the user's time zone.)
 */
export function zonedTimeToUtc(dateKey: string, time: string, tz: string): Date {
  const [y, mo, d] = dateKey.split("-").map(Number);
  const [h, mi] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h || 0, mi || 0);
  // offset of tz at guess
  const offset = tzOffsetMs(new Date(guess), tz);
  const first = new Date(guess - offset);
  const offset2 = tzOffsetMs(first, tz);
  return offset2 === offset ? first : new Date(guess - offset2);
}

function tzOffsetMs(date: Date, tz: string): number {
  const parts = dtf(
    tz,
    { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" },
    "full",
  ).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function ageFromBirthDate(birthDate: string | null | undefined, at = new Date()): number | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T00:00:00Z`);
  if (Number.isNaN(b.getTime())) return null;
  let age = at.getUTCFullYear() - b.getUTCFullYear();
  const m = at.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && at.getUTCDate() < b.getUTCDate())) age--;
  return age;
}
