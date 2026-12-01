import Link from "next/link";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { apiTokens, syncEvents } from "@/lib/db/schema";
import { requireUser } from "@/lib/auth/dal";
import { revokeSyncToken } from "@/lib/actions/sync";
import { getAthleteContext } from "@/lib/server/athlete";
import { formatDateTime } from "@/lib/format";
import { Badge, Card, CardBody, CardHeader, Note, PageHeader } from "@/components/ui";
import { CopyField, TokenCreator } from "./SyncClient";

export const metadata: Metadata = { title: "Apple Health sync" };

function ago(d: Date): string {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <div className="mt-1 space-y-1 text-sm text-muted">{children}</div>
      </div>
    </li>
  );
}

export default async function SyncPage() {
  const user = await requireUser();
  const ctx = await getAthleteContext(user.id);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "your-app.vercel.app";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${proto}://${host}`;
  const [tokens, events] = await Promise.all([
    db.select().from(apiTokens).where(eq(apiTokens.userId, user.id)).orderBy(desc(apiTokens.createdAt)),
    db.select().from(syncEvents).where(eq(syncEvents.userId, user.id)).orderBy(desc(syncEvents.createdAt)).limit(30),
  ]);
  const active = tokens.filter((t) => !t.revokedAt);
  const last = events[0];
  const lastWorkout = events.find((e) => e.workoutsCreated > 0);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Apple Health & Apple Watch sync"
        subtitle="Workouts recorded on your Apple Watch, and daily health data from your iPhone, arrive here automatically."
      />

      <Card>
        <CardHeader title="Status" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs text-muted">Last sync received</div>
            <div className="text-lg font-semibold">{last ? ago(last.createdAt) : "Never"}</div>
            {last ? (
              <Badge tone={last.status === "ok" ? "brand" : last.status === "partial" ? "warn" : "danger"}>{last.status === "ok" ? "Success" : last.status === "partial" ? "Partial" : "Error"}</Badge>
            ) : null}
          </div>
          <div>
            <div className="text-xs text-muted">Last new workout synced</div>
            <div className="text-lg font-semibold">{lastWorkout ? ago(lastWorkout.createdAt) : "–"}</div>
          </div>
          <div>
            <div className="text-xs text-muted">Active tokens</div>
            <div className="text-lg font-semibold">{active.length}</div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="1 · Create a sync token" subtitle="Your phone uses this secret to send data to your account. Revoke it any time." />
        <CardBody>
          <TokenCreator />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="2 · Automatic sync with Health Auto Export (workouts + health data)"
          subtitle="Recommended. Sends Apple Watch workouts with GPS route, second-by-second heart rate, power and cadence, plus weight, resting HR, HRV, VO2max and sleep."
        />
        <CardBody className="space-y-4">
          <Note>
            Apple does not offer a web API for Apple Health, so an iPhone app has to send the data. This guide uses{" "}
            <a href="https://apps.apple.com/app/id1115567069" className="font-medium underline" target="_blank" rel="noreferrer">
              Health Auto Export – JSON+CSV
            </a>{" "}
            (third-party; its REST API automations require the app&apos;s premium tier). Nothing else is needed on your watch: anything the
            watch records lands in Apple Health and is picked up from there.
          </Note>
          <ol className="space-y-4">
            <Step n={1} title="Install Health Auto Export and allow Health access">
              <p>On first launch grant read access to Workouts, Workout Routes, Heart Rate and the metrics below.</p>
            </Step>
            <Step n={2} title="Create the workouts automation">
              <p>
                In the app: <b>Export → Automated → New Automation</b>. Set:
              </p>
              <ul className="list-disc space-y-0.5 pl-5">
                <li>
                  Automation Type: <b>REST API</b>
                </li>
                <li>URL:</li>
              </ul>
              <CopyField value={`${origin}/api/sync/health-auto-export`} />
              <ul className="list-disc space-y-0.5 pl-5">
                <li>
                  HTTP Headers: key <b>Authorization</b>, value <b>Bearer</b> followed by your token (copy “Header value” from step 1)
                </li>
                <li>
                  Data Type: <b>Workouts</b> · Export Format: <b>JSON</b> · Export Version: <b>Version 2</b>
                </li>
                <li>
                  Turn on <b>Include Route Data</b> and <b>Include Workout Metrics</b>, Time Grouping <b>Seconds</b> (most detailed analysis)
                </li>
                <li>
                  Date Range: <b>Since Last Sync</b> · <b>Batch Requests</b>: on · Request Timeout: 60 s or more
                </li>
                <li>
                  Sync Frequency: e.g. every <b>1 hour</b>, then switch <b>Enabled</b> on and <b>Update</b>
                </li>
              </ul>
              <p className="text-xs">
                Hosting limit: Vercel accepts request bodies up to 4.5 MB. Second-level data is roughly 1.3 MB per hour of workout, so
                workouts over ~3 hours may be rejected (shown as an error in the app&apos;s Activity Logs). If that happens, set Time
                Grouping to <b>Minutes</b> — the GPS route still keeps every point.
              </p>
            </Step>
            <Step n={3} title="Create the health metrics automation">
              <p>Same URL and header as above, with:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                <li>
                  Data Type: <b>Health Metrics</b>, selecting Weight &amp; Body Mass, Body Fat Percentage, Resting Heart Rate, Heart Rate
                  Variability, VO2 Max, Sleep Analysis, Dietary Energy, Height
                </li>
                <li>
                  Export Format <b>JSON</b>, <b>Summarize Data</b> on, Time Grouping <b>Day</b>, Date Range <b>Since Last Sync</b>, Batch Requests on
                </li>
              </ul>
            </Step>
            <Step n={4} title="Import your history once">
              <p>
                In each automation use <b>Manual Upload</b> under “Export Existing Data” with a start date as far back as you like. Or use the
                faster one-off{" "}
                <Link href="/upload?tab=apple" className="font-medium text-brand-700 underline">
                  Apple Health export.zip import
                </Link>
                . Workouts that already exist are skipped automatically.
              </p>
            </Step>
            <Step n={5} title="Keep it running">
              <p>
                iOS only reads Health data while the phone is unlocked and decides when background apps may run. Keep Background App Refresh on
                and Low Power Mode off for Health Auto Export; opening the app triggers a sync immediately. The status above shows when data last
                arrived.
              </p>
            </Step>
          </ol>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Alternative · free Apple Shortcut (daily health metrics only)" subtitle="Uses Apple's built-in Shortcuts app. It cannot send workout routes or heart-rate streams." />
        <CardBody className="space-y-3 text-sm text-muted">
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              In <b>Shortcuts</b> create a shortcut. Add <b>Find Health Samples</b> (Type: Weight, Sort by Start Date latest first, Limit 1), then
              repeat for Resting Heart Rate, Heart Rate Variability and VO2 Max.
            </li>
            <li>
              Add a <b>Dictionary</b> with keys <code>weight</code>, <code>weightUnit</code> (<code>kg</code> or <code>lb</code>), <code>restingHeartRate</code>,{" "}
              <code>hrv</code>, <code>vo2max</code>, <code>sleepHours</code> (optional) and set each value to the matching sample&apos;s <b>Value</b>.
            </li>
            <li>
              Add <b>Get Contents of URL</b>: Method <b>POST</b>, Request Body <b>JSON</b> = the Dictionary, header <b>Authorization</b> ={" "}
              <code>Bearer &lt;token&gt;</code>, URL:
            </li>
          </ol>
          <CopyField value={`${origin}/api/sync/daily`} />
          <p>
            In <b>Automation</b> create a <b>Time of Day</b> automation (e.g. 9:00 every day) that runs this shortcut with “Run Immediately”. Example
            body:
          </p>
          <pre className="overflow-x-auto rounded-md border border-line bg-canvas p-2 text-xs text-ink">{`{"weight": 80.2, "weightUnit": "kg", "restingHeartRate": 52, "hrv": 48, "vo2max": 47.9, "sleepHours": 7.3}`}</pre>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Test the connection" />
        <CardBody className="space-y-2 text-sm text-muted">
          <p>From a terminal (replace the token). A JSON reply with &quot;Token accepted&quot; means the URL and token are right:</p>
          <pre className="overflow-x-auto rounded-md border border-line bg-canvas p-2 text-xs text-ink">{`curl -H "Authorization: Bearer fm_YOUR_TOKEN" ${origin}/api/sync/health-auto-export`}</pre>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Tokens" />
        {tokens.length ? (
          <table className="tabular w-full text-sm">
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id} className="border-t border-line">
                  <td className="px-4 py-2 font-medium">{t.name}</td>
                  <td className="px-2 py-2 font-mono text-xs text-muted">{t.prefix}…</td>
                  <td className="px-2 py-2 text-xs text-muted">created {formatDateTime(t.createdAt, ctx.tz)}</td>
                  <td className="px-2 py-2 text-xs text-muted">{t.lastUsedAt ? `used ${ago(t.lastUsedAt)}` : "never used"}</td>
                  <td className="px-4 py-2 text-right">
                    {t.revokedAt ? (
                      <Badge>Revoked</Badge>
                    ) : (
                      <form action={revokeSyncToken}>
                        <input type="hidden" name="id" value={t.id} />
                        <button className="text-xs font-medium text-red-700 hover:underline">Revoke</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <CardBody>
            <p className="text-sm text-muted">No tokens yet.</p>
          </CardBody>
        )}
      </Card>

      <Card>
        <CardHeader title="Sync log" subtitle="Every request received from your phone (latest 30)" />
        {events.length ? (
          <div className="overflow-x-auto">
            <table className="tabular w-full min-w-[640px] text-sm">
              <thead className="bg-canvas text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-2 py-2 font-medium">Source</th>
                  <th className="px-2 py-2 font-medium">Result</th>
                  <th className="px-2 py-2 font-medium">Workouts (new / existing)</th>
                  <th className="px-2 py-2 font-medium">Days of metrics</th>
                  <th className="px-4 py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className="whitespace-nowrap px-4 py-2">{formatDateTime(e.createdAt, ctx.tz)}</td>
                    <td className="px-2 py-2 text-muted">
                      {e.source === "health_auto_export" ? "Health Auto Export" : "Shortcut"}
                      {e.automation && e.source === "health_auto_export" ? <div className="text-xs">{e.automation}</div> : null}
                    </td>
                    <td className="px-2 py-2">
                      <Badge tone={e.status === "ok" ? "brand" : e.status === "partial" ? "warn" : "danger"}>{e.status}</Badge>
                    </td>
                    <td className="px-2 py-2">
                      {e.workoutsCreated} / {e.workoutsDuplicate}
                    </td>
                    <td className="px-2 py-2">{e.daysOfMetrics}</td>
                    <td className="max-w-xs px-4 py-2 text-xs text-muted">
                      {(e.messages ?? []).slice(0, 3).map((m, i) => (
                        <div key={i} className="truncate" title={m}>
                          {m}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <CardBody>
            <p className="text-sm text-muted">Nothing received yet.</p>
          </CardBody>
        )}
      </Card>
    </div>
  );
}
