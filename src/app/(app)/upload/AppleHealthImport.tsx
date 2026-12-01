"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { parseAppleHealthExport, type HealthImportResult } from "@/lib/parsers/appleHealth";
import { postJson, uploadActivity } from "@/lib/client/upload";
import { sportLabel } from "@/lib/analysis/sports";
import { Button, Field, Input, Note, ProgressBar } from "@/components/ui";

type Phase = "idle" | "parsing" | "parsed" | "importing" | "done" | "error";

export function AppleHealthImport() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [since, setSince] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [label, setLabel] = useState("");
  const [result, setResult] = useState<HealthImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{ created: number; duplicates: number; failed: { when: string; error: string }[]; days: number } | null>(
    null,
  );

  const parse = async () => {
    if (!file) return;
    setPhase("parsing");
    setError(null);
    setProgress(0);
    try {
      const res = await parseAppleHealthExport(file, {
        since: since ? Date.parse(`${since}T00:00:00`) : undefined,
        onProgress: (f, l) => {
          setProgress(f);
          setLabel(l);
        },
      });
      setResult(res);
      setPhase("parsed");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the export");
      setPhase("error");
    }
  };

  const runImport = async () => {
    if (!result) return;
    setPhase("importing");
    const failed: { when: string; error: string }[] = [];
    let created = 0;
    let duplicates = 0;
    const total = result.workouts.length + 1;
    let done = 0;
    try {
      // daily metrics first (weight, resting HR…) so activities can use them
      for (let i = 0; i < result.daily.length; i += 1000) {
        await postJson("/api/health-import", {
          daily: result.daily.slice(i, i + 1000),
          profile: i === 0 ? result.profile : undefined,
        });
      }
      if (!result.daily.length && Object.keys(result.profile).length) {
        await postJson("/api/health-import", { daily: [], profile: result.profile });
      }
    } catch (e) {
      failed.push({ when: "Daily health metrics", error: e instanceof Error ? e.message : "failed" });
    }
    done++;
    setProgress(done / total);
    setLabel("Importing workouts");
    const queue = [...result.workouts];
    const worker = async () => {
      while (queue.length) {
        const w = queue.shift()!;
        try {
          const r = await uploadActivity(w);
          if (r.duplicateOf) duplicates++;
          else created++;
        } catch (e) {
          failed.push({
            when: `${sportLabel(w.sport)} ${new Date(w.startTime).toLocaleString()}`,
            error: e instanceof Error ? e.message : "failed",
          });
        }
        done++;
        setProgress(done / total);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setReport({ created, duplicates, failed, days: result.daily.length });
    setPhase("done");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <Note>
        Want new Apple Watch workouts to appear automatically? Set up{" "}
        <Link href="/settings/sync" className="font-semibold underline">
          Apple Health auto-sync
        </Link>
        . Use the one-off import below to bring in your history.
      </Note>
      <Note>
        On your iPhone open <b>Health</b> → tap your profile picture → <b>Export All Health Data</b>. Save the
        <code className="mx-1">export.zip</code> (AirDrop, Files or iCloud Drive) and choose it below. The file is read in
        your browser; only workouts and daily summaries are sent to your database. Large exports (1&nbsp;GB+) take a few
        minutes.
      </Note>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Apple Health export.zip" htmlFor="ahfile">
          <Input
            id="ahfile"
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            disabled={phase === "parsing" || phase === "importing"}
          />
        </Field>
        <Field label="Only import data since (optional)" htmlFor="since" hint="Leave empty to import everything.">
          <Input id="since" type="date" value={since} onChange={(e) => setSince(e.target.value)} />
        </Field>
      </div>
      {phase === "idle" || phase === "error" ? (
        <Button type="button" onClick={parse} disabled={!file}>
          Read export
        </Button>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {phase === "parsing" || phase === "importing" ? (
        <div className="space-y-1">
          <ProgressBar value={progress} max={1} />
          <p className="text-xs text-muted">
            {label}… {Math.round(progress * 100)}%
          </p>
        </div>
      ) : null}
      {phase === "parsed" && result ? (
        <div className="rounded-lg border border-line bg-white p-4">
          <p className="text-sm font-semibold">Ready to import</p>
          <ul className="mt-2 grid gap-1 text-sm text-muted sm:grid-cols-2">
            <li>{result.workouts.length} workouts ({result.counts.routes ?? 0} with GPS routes)</li>
            <li>{result.daily.length} days of body &amp; recovery metrics</li>
            <li>{result.counts.weight ?? 0} weight readings</li>
            <li>{result.counts.restingHr ?? 0} resting heart rate readings</li>
            <li>{result.counts.hrv ?? 0} HRV readings</li>
            <li>{result.counts.vo2max ?? 0} Apple VO2max estimates</li>
          </ul>
          <p className="mt-2 text-xs text-muted">Workouts that already exist (same start time) are skipped automatically.</p>
          <Button type="button" className="mt-3" onClick={runImport}>
            Import now
          </Button>
        </div>
      ) : null}
      {phase === "done" && report ? (
        <div className="rounded-lg border border-line bg-white p-4 text-sm">
          <p className="font-semibold">Import finished</p>
          <p className="mt-1 text-muted">
            {report.created} new activities, {report.duplicates} already present, {report.days} days of health metrics.
          </p>
          {report.failed.length ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-red-700">{report.failed.length} items failed</summary>
              <ul className="mt-1 list-disc pl-5 text-xs text-muted">
                {report.failed.slice(0, 50).map((f, i) => (
                  <li key={i}>
                    {f.when}: {f.error}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <Link href="/activities" className="mt-3 inline-block font-medium text-brand-700 hover:underline">
            Go to my activities
          </Link>
        </div>
      ) : null}
    </div>
  );
}
