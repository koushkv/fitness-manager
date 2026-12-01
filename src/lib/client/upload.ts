import type { ParsedActivity } from "@/lib/analysis/types";

/** POST JSON, gzip-compressed in the browser when supported (keeps large tracks under platform body limits). */
export async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const json = JSON.stringify(payload);
  let body: BodyInit = json;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (typeof CompressionStream !== "undefined" && json.length > 50_000) {
    const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
    body = await new Response(stream).blob();
    headers["x-body-encoding"] = "gzip";
  }
  const res = await fetch(url, { method: "POST", headers, body, credentials: "same-origin" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}

export interface UploadResult {
  id: string;
  name: string;
  duplicateOf?: string;
}

export function uploadActivity(
  activity: ParsedActivity,
  overrides?: { name?: string; sport?: string; rpe?: number | null; workoutType?: string | null; description?: string },
) {
  return postJson<UploadResult>("/api/activities", { activity, overrides });
}
