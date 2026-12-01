import { NextResponse } from "next/server";
import { getProfile } from "@/lib/auth/dal";
import { bulkHealthSchema } from "@/lib/validation";
import { ApiError, apiError, assertSameOrigin, readJsonBody, requireApiUser } from "@/lib/server/api";
import { fillEmptyProfile, upsertDailyHealth } from "@/lib/server/health";

export const maxDuration = 60;

/** Upsert daily health metrics (Apple Health export.zip import from the browser). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireApiUser();
    const parsed = bulkHealthSchema.safeParse(await readJsonBody(req));
    if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid data");
    const { daily, profile } = parsed.data;
    await getProfile(user.id); // ensure the profile row exists
    await upsertDailyHealth(user.id, daily);
    if (profile) await fillEmptyProfile(user.id, profile);
    return NextResponse.json({ ok: true, days: daily.length });
  } catch (e) {
    return apiError(e);
  }
}
