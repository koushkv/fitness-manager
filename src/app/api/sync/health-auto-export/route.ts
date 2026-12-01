import { NextResponse } from "next/server";
import { parseHealthAutoExport } from "@/lib/parsers/healthAutoExport";
import { applySync, authenticateSync, logSync, readSyncBody, syncErrorResponse, syncResponse } from "@/lib/server/sync";

export const maxDuration = 60;

/**
 * Receiver for the "Health Auto Export" iOS app's REST API automation.
 * Authenticate with the header  Authorization: Bearer <sync token>.
 * Accepts Health Metrics and Workouts (Version 1 or 2) JSON exports, batched or not.
 */
export async function POST(req: Request) {
  const started = Date.now();
  let auth: { userId: string; tokenId: string } | null = null;
  let bytes = 0;
  const automation = req.headers.get("automation-name");
  try {
    auth = await authenticateSync(req);
    const body = await readSyncBody(req);
    bytes = body.bytes;
    const parsed = parseHealthAutoExport(body.json);
    const outcome = await applySync(auth.userId, parsed, started);
    outcome.messages.unshift(...parsed.warnings);
    if (parsed.ignoredMetrics.length) outcome.messages.push(`Not used: ${parsed.ignoredMetrics.slice(0, 20).join(", ")}`);
    await logSync({ userId: auth.userId, tokenId: auth.tokenId, source: "health_auto_export", automation, outcome, bytes, started });
    return syncResponse(outcome);
  } catch (e) {
    if (auth) {
      await logSync({
        userId: auth.userId,
        tokenId: auth.tokenId,
        source: "health_auto_export",
        automation,
        outcome: null,
        bytes,
        started,
        error: e instanceof Error ? e.message : "error",
      }).catch(() => {});
    }
    return syncErrorResponse(e);
  }
}

/** Lets you test the URL and token from a browser or curl:  GET with the Authorization header. */
export async function GET(req: Request) {
  try {
    await authenticateSync(req);
    return NextResponse.json({ ok: true, message: "Token accepted. Send POST requests with your Health Auto Export JSON." });
  } catch (e) {
    return syncErrorResponse(e);
  }
}
