import { describe, expect, it } from "vitest";
import { Encoder, Profile } from "@garmin/fitsdk";
import { parseGpx } from "../gpx";
import { parseTcx } from "../tcx";
import { parseFit } from "../fit";
import { XmlScanner } from "../xml";
import { summarize } from "@/lib/analysis/summarize";

function gpxSample(n: number) {
  const pts: string[] = [];
  const start = Date.UTC(2026, 4, 3, 6, 30, 0);
  for (let i = 0; i < n; i++) {
    const lat = (47.6 + (i * 3) / 111195).toFixed(7);
    const time = new Date(start + i * 1000).toISOString();
    pts.push(`<trkpt lat="${lat}" lon="-122.3"><ele>${(20 + i * 0.01).toFixed(2)}</ele><time>${time}</time>
      <extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${140 + (i % 5)}</gpxtpx:hr><gpxtpx:cad>85</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Apple Watch &amp; Co" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
 <metadata><time>2026-05-03T06:30:00Z</time></metadata>
 <trk><name>Morning Run</name><type>running</type><trkseg>
 ${pts.join("\n")}
 </trkseg></trk></gpx>`;
}

describe("xml scanner", () => {
  it("handles chunk boundaries, entities, CDATA and comments", () => {
    const events: string[] = [];
    const s = new XmlScanner({
      open: (n, a) => events.push(`open:${n}:${JSON.stringify(a)}`),
      close: (n) => events.push(`close:${n}`),
      text: (t) => events.push(`text:${t}`),
    });
    const xml = `<?xml version="1.0"?><!-- c --><a x="1 &gt; 0" y='q'><b>t &amp; u</b><![CDATA[<raw>]]><c/></a>`;
    for (let i = 0; i < xml.length; i += 3) s.push(xml.slice(i, i + 3));
    s.end();
    expect(events).toEqual([
      'open:a:{"x":"1 > 0","y":"q"}',
      "open:b:{}",
      "text:t & u",
      "close:b",
      "text:<raw>",
      "open:c:{}",
      "close:c",
      "close:a",
    ]);
  });
});

describe("GPX", () => {
  it("parses track points with extensions", () => {
    const a = parseGpx(gpxSample(600), "run.gpx");
    expect(a.sport).toBe("run");
    expect(a.name).toBe("Morning Run");
    expect(a.device).toBe("Apple Watch & Co");
    expect(a.startTime).toBe("2026-05-03T06:30:00.000Z");
    expect(a.streams.t.length).toBe(600);
    expect(a.streams.hr![0]).toBe(140);
    expect(a.streams.cad![10]).toBe(85);
    const { summary } = summarize(a);
    expect(summary.distanceM).toBeGreaterThan(1790);
    expect(summary.distanceM).toBeLessThan(1800);
    expect(summary.avgHr).toBeCloseTo(142, 0);
  });
  it("rejects routes without timestamps", () => {
    expect(() => parseGpx(`<gpx><rte><rtept lat="1" lon="1"/></rte></gpx>`)).toThrow(/route/);
  });
});

describe("TCX", () => {
  it("parses laps and trackpoints", () => {
    const tps = Array.from({ length: 300 }, (_, i) => {
      const t = new Date(Date.UTC(2026, 0, 1, 7, 0, i)).toISOString();
      return `<Trackpoint><Time>${t}</Time><Position><LatitudeDegrees>${(40 + i * 0.00003).toFixed(6)}</LatitudeDegrees><LongitudeDegrees>-74</LongitudeDegrees></Position>
<AltitudeMeters>10</AltitudeMeters><DistanceMeters>${i * 3.3}</DistanceMeters><HeartRateBpm><Value>150</Value></HeartRateBpm>
<Extensions><ns3:TPX><ns3:Speed>3.3</ns3:Speed><ns3:RunCadence>88</ns3:RunCadence></ns3:TPX></Extensions></Trackpoint>`;
    }).join("");
    const xml = `<?xml version="1.0"?><TrainingCenterDatabase><Activities><Activity Sport="Running"><Id>2026-01-01T07:00:00Z</Id>
<Lap StartTime="2026-01-01T07:00:00Z"><TotalTimeSeconds>299</TotalTimeSeconds><DistanceMeters>986.7</DistanceMeters><Calories>70</Calories>
<AverageHeartRateBpm><Value>150</Value></AverageHeartRateBpm><Track>${tps}</Track></Lap></Activity></Activities>
<Author><Name>x</Name></Author></TrainingCenterDatabase>`;
    const a = parseTcx(xml, "a.tcx");
    expect(a.sport).toBe("run");
    expect(a.totals?.calories).toBe(70);
    expect(a.totals?.distanceM).toBeCloseTo(986.7);
    expect(a.streams.dist![299]).toBeCloseTo(986.7);
    expect(a.streams.cad![5]).toBe(88);
    const { summary } = summarize(a);
    expect(summary.distanceM).toBeCloseTo(986.7, 0);
  });
});

describe("FIT", () => {
  it("decodes an encoded activity", () => {
    const enc = new Encoder();
    // test fixtures use the SDK's documented camelCase field names
    const m = (o: Record<string, unknown>) => o as never;
    const start = new Date(Date.UTC(2026, 2, 10, 17, 0, 0));
    enc.onMesg(Profile.MesgNum.FILE_ID, m({ manufacturer: "development", product: 1, timeCreated: start, type: "activity" }));
    const DEG_TO_SEMI = 2 ** 31 / 180;
    for (let i = 0; i <= 1200; i++) {
      enc.onMesg(Profile.MesgNum.RECORD, m({
        timestamp: new Date(start.getTime() + i * 1000),
        positionLat: Math.round((45 + (i * 8) / 111195) * DEG_TO_SEMI),
        positionLong: Math.round(7 * DEG_TO_SEMI),
        distance: i * 8,
        enhancedSpeed: 8,
        enhancedAltitude: 300,
        heartRate: 135,
        power: 200 + (i % 2) * 20,
        cadence: 90,
      }));
    }
    enc.onMesg(Profile.MesgNum.SESSION, m({
      timestamp: new Date(start.getTime() + 1200 * 1000),
      startTime: start,
      sport: "cycling",
      subSport: "road",
      totalElapsedTime: 1200,
      totalTimerTime: 1200,
      totalDistance: 9600,
      totalCalories: 300,
      totalAscent: 5,
    }));
    const bytes = enc.close();
    const a = parseFit(bytes, "ride.fit");
    expect(a.sport).toBe("ride");
    expect(a.startTime).toBe(start.toISOString());
    expect(a.totals?.calories).toBe(300);
    expect(a.streams.t.length).toBe(1201);
    expect(a.streams.lat![0]).toBeCloseTo(45, 5);
    const { summary } = summarize(a);
    expect(summary.distanceM).toBeCloseTo(9600, 0);
    expect(summary.avgPower).toBeCloseTo(210, 0);
    expect(summary.normalizedPower!).toBeGreaterThanOrEqual(210);
    expect(summary.powerCurve!.find(([d]) => d === 600)![1]).toBeCloseTo(210, 0);
    expect(summary.elevationGainM).toBe(5);
  });
});
