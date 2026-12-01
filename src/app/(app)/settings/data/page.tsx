import Link from "next/link";
import type { Metadata } from "next";
import { count, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { activities, bodyMetrics, strengthSets } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { Card, CardBody, CardHeader, Note, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Import & export" };

export default async function DataPage() {
  const user = await requireUser();
  const [[a], [b], [s]] = await Promise.all([
    db.select({ n: count() }).from(activities).where(eq(activities.userId, user.id)),
    db.select({ n: count() }).from(bodyMetrics).where(eq(bodyMetrics.userId, user.id)),
    db.select({ n: count() }).from(strengthSets).where(eq(strengthSets.userId, user.id)),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="Import & export" subtitle={`${a.n} activities · ${b.n} days of body metrics · ${s.n} strength sets`} />
      <Card>
        <CardHeader title="Export" subtitle="Your data is yours — take it anywhere" />
        <CardBody className="space-y-3 text-sm">
          <p>
            <a href="/api/export?format=json" className="font-semibold text-brand-700 hover:underline">
              Download full export (JSON)
            </a>{" "}
            — every activity with its raw sample streams, laps, strength sets, body metrics, goals, targets, gear, segments and routes.
          </p>
          <p>
            <a href="/api/export?format=csv" className="font-semibold text-brand-700 hover:underline">
              Download activity summary (CSV)
            </a>{" "}
            — one row per activity for spreadsheets.
          </p>
          <p className="text-muted">Individual activities can be downloaded as GPX from each activity page.</p>
          <Note>
            For disaster recovery, enable your database provider&apos;s backups (Neon and Supabase include point-in-time restore) in addition to
            these exports.
          </Note>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Import" />
        <CardBody className="space-y-2 text-sm">
          <p>
            <Link href="/upload" className="font-semibold text-brand-700 hover:underline">
              Upload FIT / GPX / TCX files
            </Link>{" "}
            — from Garmin Connect, Coros, Wahoo, Suunto, Polar, Zwift. Bulk exports work: select every file at once.
          </p>
          <p>
            <Link href="/upload?tab=apple" className="font-semibold text-brand-700 hover:underline">
              Import Apple Health export
            </Link>{" "}
            — Apple Watch workouts with GPS routes and heart rate, plus weight, resting HR, HRV, VO2max and sleep.
          </p>
          <p className="text-muted">
            Moving from Strava? Request your archive (Settings → My Account → Download or delete your account) and upload the files from its
            activities folder. Duplicates are detected automatically by start time.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
