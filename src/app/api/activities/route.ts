import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getProfile } from "@/lib/auth/dal";
import { uploadSchema } from "@/lib/validation";
import { ingestActivity } from "@/lib/server/ingest";
import { ApiError, apiError, assertSameOrigin, readJsonBody, requireApiUser } from "@/lib/server/api";
import type { ParsedActivity } from "@/lib/analysis/types";
import type { Sport } from "@/lib/analysis/sports";

export const maxDuration = 60;

/** Create an activity from a parsed file (parsing happens in the browser; all metrics are computed here). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireApiUser();
    const body = await readJsonBody(req);
    const parsed = uploadSchema.safeParse(body);
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid activity");
    const profile = await getProfile(user.id);
    const result = await ingestActivity(user.id, profile.timezone, parsed.data.activity as ParsedActivity, {
      ...parsed.data.overrides,
      sport: parsed.data.overrides?.sport as Sport | undefined,
    });
    if (!result.duplicateOf) revalidatePath("/", "layout");
    return NextResponse.json(result, { status: result.duplicateOf ? 200 : 201 });
  } catch (e) {
    return apiError(e);
  }
}
