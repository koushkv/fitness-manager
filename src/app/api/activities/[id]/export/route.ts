import { NextResponse } from "next/server";
import { getActivity, getStreams } from "@/lib/server/queries";
import { apiError, requireApiUser, ApiError } from "@/lib/server/api";
import { sportLabel } from "@/lib/analysis/sports";

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Export an activity's recorded track as GPX 1.1 with Garmin TrackPointExtension (hr, cad). */
export async function GET(_req: Request, { params }: RouteContext<"/api/activities/[id]/export">) {
  try {
    const user = await requireApiUser();
    const { id } = await params;
    const a = await getActivity(user.id, id);
    if (!a) throw new ApiError(404, "Not found");
    const s = await getStreams(a.id);
    if (!s || s.t.length < 2) throw new ApiError(404, "This activity has no recorded track");
    const start = a.startTime.getTime();
    const pts: string[] = [];
    for (let i = 0; i < s.t.length; i++) {
      const lat = s.lat?.[i];
      const lng = s.lng?.[i];
      const time = new Date(start + s.t[i] * 1000).toISOString();
      const ext: string[] = [];
      if (s.hr?.[i] != null) ext.push(`<gpxtpx:hr>${Math.round(s.hr[i]!)}</gpxtpx:hr>`);
      if (s.cad?.[i] != null) ext.push(`<gpxtpx:cad>${Math.round(s.cad[i]!)}</gpxtpx:cad>`);
      if (s.temp?.[i] != null) ext.push(`<gpxtpx:atemp>${s.temp[i]}</gpxtpx:atemp>`);
      const power = s.pwr?.[i] != null ? `<power>${Math.round(s.pwr[i]!)}</power>` : "";
      const extensions = ext.length || power ? `<extensions>${power}${ext.length ? `<gpxtpx:TrackPointExtension>${ext.join("")}</gpxtpx:TrackPointExtension>` : ""}</extensions>` : "";
      const ele = s.alt?.[i] != null ? `<ele>${s.alt[i]}</ele>` : "";
      if (lat != null && lng != null) pts.push(`<trkpt lat="${lat}" lon="${lng}">${ele}<time>${time}</time>${extensions}</trkpt>`);
      else if (!s.lat) pts.push(`<trkpt lat="0" lon="0">${ele}<time>${time}</time>${extensions}</trkpt>`);
    }
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Fitness Manager" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
<metadata><name>${esc(a.name)}</name><time>${a.startTime.toISOString()}</time></metadata>
<trk><name>${esc(a.name)}</name><type>${esc(sportLabel(a.sport))}</type><trkseg>
${pts.join("\n")}
</trkseg></trk></gpx>`;
    const filename = `${a.startTime.toISOString().slice(0, 10)}-${a.name.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.gpx`;
    return new NextResponse(gpx, {
      headers: {
        "content-type": "application/gpx+xml; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
