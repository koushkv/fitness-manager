import type { ParsedActivity } from "@/lib/analysis/types";
import { parseGpx } from "./gpx";
import { parseTcx } from "./tcx";
import { parseFit } from "./fit";

async function readMaybeGzip(file: File): Promise<Uint8Array> {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    const ds = new DecompressionStream("gzip");
    const out = await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(out);
  }
  return buf;
}

export const ACCEPTED_EXTENSIONS = [".gpx", ".tcx", ".fit", ".gpx.gz", ".tcx.gz", ".fit.gz"];

/** Parse an activity file in the browser. Supports .gpx, .tcx, .fit (optionally .gz compressed). */
export async function parseActivityFile(file: File): Promise<ParsedActivity> {
  const name = file.name.toLowerCase().replace(/\.gz$/, "");
  const bytes = await readMaybeGzip(file);
  if (name.endsWith(".fit")) return parseFit(bytes, file.name);
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  if (name.endsWith(".gpx") || /<gpx[\s>]/.test(text.slice(0, 2000))) return parseGpx(text, file.name);
  if (name.endsWith(".tcx") || /<TrainingCenterDatabase/.test(text.slice(0, 2000))) return parseTcx(text, file.name);
  throw new Error("Unsupported file type. Use .gpx, .tcx or .fit.");
}
