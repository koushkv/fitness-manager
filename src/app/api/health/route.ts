import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db, isDbConfigured } from "@/lib/db";

/** Liveness / database connectivity check (no user data). */
export async function GET() {
  if (!isDbConfigured()) return NextResponse.json({ ok: false, database: "not_configured" }, { status: 503 });
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({ ok: true, database: "ok" });
  } catch {
    return NextResponse.json({ ok: false, database: "unreachable" }, { status: 503 });
  }
}
