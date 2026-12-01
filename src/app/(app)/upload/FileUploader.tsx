"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { CheckCircle2, FileUp, Loader2, AlertTriangle, Copy } from "lucide-react";
import { parseActivityFile } from "@/lib/parsers";
import { summarize } from "@/lib/analysis/summarize";
import { SPORT_GROUPS, SPORTS, type Sport } from "@/lib/analysis/sports";
import type { ParsedActivity } from "@/lib/analysis/types";
import { uploadActivity } from "@/lib/client/upload";
import { formatDistance, formatDuration, type Units } from "@/lib/format";
import { Button, Input, Select } from "@/components/ui";

type Item = {
  key: string;
  file: File;
  status: "parsing" | "ready" | "error" | "uploading" | "done" | "duplicate";
  error?: string;
  parsed?: ParsedActivity;
  sport?: Sport;
  name?: string;
  preview?: { distanceM: number; movingS: number };
  result?: { id: string; name: string };
};

export function SportSelect({ value, onChange, name }: { value: string; onChange?: (s: Sport) => void; name?: string }) {
  return (
    <Select name={name} value={value} onChange={(e) => onChange?.(e.target.value as Sport)} className="h-9 py-1">
      {SPORT_GROUPS.map((g) => (
        <optgroup key={g.key} label={g.label}>
          {g.sports.map((s) => (
            <option key={s} value={s}>
              {SPORTS[s].label}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

export function FileUploader({ units }: { units: Units }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const update = (key: string, patch: Partial<Item>) =>
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files);
    const newItems: Item[] = list.map((file, i) => ({ key: `${Date.now()}-${i}-${file.name}`, file, status: "parsing" }));
    setItems((prev) => [...prev, ...newItems]);
    for (const it of newItems) {
      try {
        const parsed = await parseActivityFile(it.file);
        const { summary } = summarize(parsed);
        update(it.key, {
          status: "ready",
          parsed,
          sport: parsed.sport,
          name: parsed.name ?? "",
          preview: { distanceM: summary.distanceM, movingS: summary.movingS },
        });
      } catch (e) {
        update(it.key, { status: "error", error: e instanceof Error ? e.message : "Could not read file" });
      }
    }
  }, []);

  const uploadAll = async () => {
    setBusy(true);
    const ready = items.filter((i) => i.status === "ready");
    for (const it of ready) {
      update(it.key, { status: "uploading" });
      try {
        const res = await uploadActivity(it.parsed!, { sport: it.sport, name: it.name || undefined });
        update(it.key, { status: res.duplicateOf ? "duplicate" : "done", result: res });
      } catch (e) {
        update(it.key, { status: "error", error: e instanceof Error ? e.message : "Upload failed" });
      }
    }
    setBusy(false);
  };

  const readyCount = items.filter((i) => i.status === "ready").length;

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        className={clsx(
          "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
          drag ? "border-brand-500 bg-brand-50" : "border-line bg-white",
        )}
      >
        <FileUp className="mb-2 h-8 w-8 text-brand-600" />
        <p className="text-sm font-semibold">Drop .fit, .gpx or .tcx files here</p>
        <p className="mt-1 text-xs text-muted">
          Garmin, Coros, Wahoo, Suunto, Polar, Apple Watch (via exported GPX/FIT), Zwift… Gzipped files work too. Up to 100
          files at once.
        </p>
        <Button type="button" variant="secondary" className="mt-4" onClick={() => inputRef.current?.click()}>
          Choose files
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".fit,.gpx,.tcx,.gz"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {items.length > 0 ? (
        <div className="mt-4 overflow-hidden rounded-lg border border-line bg-white">
          <ul className="divide-y divide-line">
            {items.map((it) => (
              <li key={it.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="w-6">
                  {it.status === "parsing" || it.status === "uploading" ? (
                    <Loader2 className="h-5 w-5 animate-spin text-muted" />
                  ) : it.status === "done" ? (
                    <CheckCircle2 className="h-5 w-5 text-brand-600" />
                  ) : it.status === "duplicate" ? (
                    <Copy className="h-5 w-5 text-amber-600" />
                  ) : it.status === "error" ? (
                    <AlertTriangle className="h-5 w-5 text-red-600" />
                  ) : (
                    <FileUp className="h-5 w-5 text-muted" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{it.file.name}</div>
                  <div className="text-xs text-muted">
                    {it.status === "error" ? (
                      <span className="text-red-600">{it.error}</span>
                    ) : it.parsed ? (
                      <>
                        {new Date(it.parsed.startTime).toLocaleString()} ·{" "}
                        {it.preview && it.preview.distanceM > 0 ? `${formatDistance(it.preview.distanceM, units)} · ` : ""}
                        {formatDuration(it.preview?.movingS)}
                      </>
                    ) : (
                      "Reading…"
                    )}
                  </div>
                </div>
                {it.status === "ready" ? (
                  <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                    <Input
                      placeholder="Name (optional)"
                      value={it.name ?? ""}
                      onChange={(e) => update(it.key, { name: e.target.value })}
                      className="h-9 py-1 sm:w-56"
                    />
                    <div className="sm:w-48">
                      <SportSelect value={it.sport ?? "run"} onChange={(s) => update(it.key, { sport: s })} />
                    </div>
                  </div>
                ) : null}
                {it.status === "done" && it.result ? (
                  <Link href={`/activities/${it.result.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                    View
                  </Link>
                ) : null}
                {it.status === "duplicate" && it.result ? (
                  <Link href={`/activities/${it.result.id}`} className="text-sm text-amber-700 hover:underline">
                    Already uploaded
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-line bg-canvas px-4 py-3">
            <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => setItems([])} disabled={busy}>
              Clear list
            </button>
            <Button type="button" onClick={uploadAll} disabled={busy || readyCount === 0}>
              {busy ? "Saving…" : `Save ${readyCount} ${readyCount === 1 ? "activity" : "activities"}`}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
