/** Apple Health / Health Auto Export timestamp "2024-01-01 07:00:00 -0800" → epoch ms (NaN if invalid). */
export function parseHealthDate(s: string | undefined): number {
  if (!s || s.length < 19) return NaN;
  if (s[10] === "T") return Date.parse(s); // ISO 8601 variants
  const iso = `${s.slice(0, 10)}T${s.slice(11, 19)}${s.length >= 25 ? `${s.slice(20, 23)}:${s.slice(23, 25)}` : "Z"}`;
  return Date.parse(iso);
}
