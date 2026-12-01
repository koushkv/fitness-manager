import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseAppleHealthExport, parseHealthDate } from "../appleHealth";
import { summarize } from "@/lib/analysis/summarize";

function fmt(ms: number) {
  // "YYYY-MM-DD HH:MM:SS +0000"
  return new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " +0000";
}

describe("Apple Health export", () => {
  it("parses dates with offsets", () => {
    expect(parseHealthDate("2024-01-01 07:00:00 -0800")).toBe(Date.UTC(2024, 0, 1, 15, 0, 0));
  });

  it("extracts workouts with routes, heart rate and daily metrics", async () => {
    const start = Date.UTC(2026, 3, 10, 6, 0, 0);
    const dur = 1800;
    const records: string[] = [];
    for (let i = 0; i <= dur; i += 5) {
      records.push(
        `<Record type="HKQuantityTypeIdentifierHeartRate" sourceName="Watch" unit="count/min" startDate="${fmt(start + i * 1000)}" endDate="${fmt(start + i * 1000)}" value="${150 + (i % 10 === 0 ? 2 : 0)}"><MetadataEntry key="HKMetadataKeyHeartRateMotionContext" value="2"/></Record>`,
      );
    }
    records.push(`<Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="lb" startDate="2026-04-10 07:00:00 -0700" endDate="2026-04-10 07:00:00 -0700" value="176.37"/>`);
    records.push(`<Record type="HKQuantityTypeIdentifierRestingHeartRate" sourceName="Watch" unit="count/min" startDate="2026-04-10 00:00:00 -0700" endDate="2026-04-10 23:00:00 -0700" value="52"/>`);
    records.push(`<Record type="HKQuantityTypeIdentifierVO2Max" sourceName="Watch" unit="mL/min·kg" startDate="2026-04-10 07:30:00 -0700" endDate="2026-04-10 07:30:00 -0700" value="48.3"/>`);
    records.push(`<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-04-09 23:00:00 -0700" endDate="2026-04-10 03:00:00 -0700" value="HKCategoryValueSleepAnalysisAsleepCore"/>`);
    records.push(`<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Phone" startDate="2026-04-10 02:00:00 -0700" endDate="2026-04-10 06:30:00 -0700" value="HKCategoryValueSleepAnalysisAsleepUnspecified"/>`);
    records.push(`<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" startDate="2026-04-09 22:30:00 -0700" endDate="2026-04-10 06:45:00 -0700" value="HKCategoryValueSleepAnalysisInBed"/>`);
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [
<!ELEMENT HealthData (ExportDate,Me,(Record|Correlation|Workout|ActivitySummary|ClinicalRecord|Audiogram|VisionPrescription)*)>
<!ATTLIST HealthData locale CDATA #REQUIRED>
]>
<HealthData locale="en_US">
 <ExportDate value="2026-04-11 10:00:00 -0700"/>
 <Me HKCharacteristicTypeIdentifierDateOfBirth="1990-05-01" HKCharacteristicTypeIdentifierBiologicalSex="HKBiologicalSexMale" HKCharacteristicTypeIdentifierBloodType="HKBloodTypeNotSet"/>
 ${records.join("\n ")}
 <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" sourceName="Watch" startDate="${fmt(start)}" endDate="${fmt(start + dur * 1000)}">
  <MetadataEntry key="HKIndoorWorkout" value="0"/>
  <MetadataEntry key="HKElevationAscended" value="1200 cm"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierActiveEnergyBurned" startDate="${fmt(start)}" endDate="${fmt(start + dur * 1000)}" sum="350" unit="kcal"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" startDate="${fmt(start)}" endDate="${fmt(start + dur * 1000)}" sum="5.4" unit="km"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="150.5" minimum="120" maximum="160" unit="count/min"/>
  <WorkoutRoute sourceName="Watch"><FileReference path="/workout-routes/route_2026-04-10_6.00am.gpx"/></WorkoutRoute>
 </Workout>
</HealthData>`;
    const pts: string[] = [];
    for (let i = 0; i <= dur; i++) {
      pts.push(`<trkpt lon="-122.3" lat="${(47.6 + (i * 3) / 111195).toFixed(7)}"><ele>20</ele><time>${new Date(start + i * 1000).toISOString()}</time><extensions><speed>3</speed></extensions></trkpt>`);
    }
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="Apple Health Export"><trk><trkseg>${pts.join("")}</trkseg></trk></gpx>`;
    const zip = zipSync({
      "apple_health_export/export.xml": strToU8(xml),
      "apple_health_export/export_cda.xml": strToU8("<x/>"),
      "apple_health_export/workout-routes/route_2026-04-10_6.00am.gpx": strToU8(gpx),
    });
    const file = new File([zip], "export.zip", { type: "application/zip" });
    const res = await parseAppleHealthExport(file);
    expect(res.profile).toEqual({ birthDate: "1990-05-01", sex: "male" });
    expect(res.workouts.length).toBe(1);
    const w = res.workouts[0];
    expect(w.sport).toBe("run");
    expect(w.totals?.distanceM).toBeCloseTo(5400);
    expect(w.totals?.calories).toBe(350);
    expect(w.totals?.ascentM).toBe(12);
    expect(w.totals?.timerS).toBe(1800);
    expect(w.streams.t.length).toBe(1801);
    expect(w.streams.hr!.filter((x) => x !== null).length).toBe(1801);
    const { summary } = summarize(w);
    expect(summary.distanceM).toBeCloseTo(5400, -1); // GPS 5403 m scaled to device total
    expect(summary.avgHr!).toBeGreaterThan(149);
    expect(summary.avgHr!).toBeLessThan(152);
    const day = res.daily.find((d) => d.date === "2026-04-10")!;
    expect(day.weightKg).toBeCloseTo(80, 1);
    expect(day.restingHr).toBe(52);
    expect(day.vo2maxReported).toBe(48.3);
    expect(day.sleepHours).toBeCloseTo(7.5, 2); // union 23:00→06:30, in-bed ignored
  });
});
