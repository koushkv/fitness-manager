import "server-only";
import { gunzipSync } from "node:zlib";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { isDbConfigured } from "@/lib/db";
import type { SessionUser } from "@/lib/auth/session";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Rejects cross-site requests (defence in depth on top of SameSite=Lax cookies). */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return; // same-origin fetches from older browsers may omit it; cookie is SameSite=Lax
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new ApiError(403, "Cross-origin request rejected");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(403, "Invalid origin");
  }
}

export async function requireApiUser(): Promise<SessionUser> {
  if (!isDbConfigured()) throw new ApiError(503, "Database not configured");
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "Not authenticated");
  return user;
}

const MAX_COMPRESSED = 4.4 * 1024 * 1024;
const MAX_JSON = 60 * 1024 * 1024;

/** Reads a JSON body, transparently gunzipping when the client sent `x-body-encoding: gzip`. */
export async function readJsonBody(req: Request): Promise<unknown> {
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > MAX_COMPRESSED) throw new ApiError(413, "Upload too large");
  let raw = buf;
  if (req.headers.get("x-body-encoding") === "gzip") {
    try {
      raw = gunzipSync(buf, { maxOutputLength: MAX_JSON });
    } catch {
      throw new ApiError(400, "Could not decompress body");
    }
  }
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new ApiError(400, "Invalid JSON");
  }
}

export function apiError(e: unknown) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
  console.error(e);
  const message = e instanceof Error ? e.message : "Unexpected error";
  return NextResponse.json({ error: message }, { status: 500 });
}
