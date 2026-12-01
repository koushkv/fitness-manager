import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { routes } from "@/lib/db/schema";
import { apiError, ApiError, requireApiUser } from "@/lib/server/api";

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Planned route as GPX 1.1 (track + route elements for broad device compatibility). */
export async function GET(_req: Request, { params }: RouteContext<"/api/routes/[id]/gpx">) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "Not found");
    const r = (await db.select().from(routes).where(and(eq(routes.id, id), eq(routes.userId, user.id))).limit(1))[0];
    if (!r) throw new ApiError(404, "Not found");
    const trkpts = r.waypoints.map(([la, ln]) => `<trkpt lat="${la}" lon="${ln}"></trkpt>`).join("\n");
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Fitness Manager" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${esc(r.name)}</name></metadata>
<trk><name>${esc(r.name)}</name><type>${esc(r.sport)}</type><trkseg>
${trkpts}
</trkseg></trk></gpx>`;
    return new NextResponse(gpx, {
      headers: {
        "content-type": "application/gpx+xml; charset=utf-8",
        "content-disposition": `attachment; filename="${r.name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60) || "route"}.gpx"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
