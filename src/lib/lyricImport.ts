import type { LyricLine, LyricStanza, SyncWord } from "../types/karaoke";
import { buildWordsForLine, distributeLyricsToStanzas, uid } from "./timeFormat";

function parseLrcTimestamp(tag: string): number | null {
  const m = tag.match(/^(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const mins = Number(m[1]);
  const secs = Number(m[2]);
  const frac = (m[3] || "0").padEnd(3, "0").slice(0, 3);
  return mins * 60000 + secs * 1000 + Number(frac);
}

/**
 * Parses enhanced or standard LRC files.
 * Strictly preserves timingPrecision: "word" only when real `<mm:ss.xx>` word tags exist.
 */
export function parseLrcToStanzas(content: string, durationMs: number): LyricStanza[] {
  const rawLines = content.replace(/\r\n/g, "\n").split("\n");
  const parsed: Array<{
    startMs: number;
    text: string;
    words?: SyncWord[];
    precision: "word" | "line";
  }> = [];

  for (const row of rawLines) {
    const lineMatch = row.match(/^\[(\d{1,3}:\d{2}(?:[.,]\d{1,3})?)\](.*)$/);
    if (!lineMatch) continue;
    const startMs = parseLrcTimestamp(lineMatch[1]);
    if (startMs === null) continue;
    const body = lineMatch[2].trim();
    if (!body) continue;

    // Detect enhanced word-level LRC tags: <00:12.34>Word
    const wordRegex = /<(\d{1,3}:\d{2}(?:[.,]\d{1,3})?)>([^<]+)/g;
    const wordMatches = [...body.matchAll(wordRegex)];
    if (wordMatches.length > 0) {
      const words: SyncWord[] = [];
      let cleanParts: string[] = [];
      wordMatches.forEach((wm, idx) => {
        const ws = parseLrcTimestamp(wm[1]) ?? startMs;
        const txt = wm[2].trim();
        if (!txt) return;
        cleanParts.push(txt);
        const nextWs =
          idx + 1 < wordMatches.length
            ? parseLrcTimestamp(wordMatches[idx + 1][1]) ?? ws + 500
            : ws + 600;
        words.push({ text: txt, startMs: ws, endMs: Math.max(ws + 80, nextWs) });
      });
      parsed.push({
        startMs,
        text: cleanParts.join(" "),
        words,
        precision: "word",
      });
    } else {
      parsed.push({
        startMs,
        text: body,
        precision: "line",
      });
    }
  }

  if (parsed.length === 0) return [];
  parsed.sort((a, b) => a.startMs - b.startMs);

  const lines: LyricLine[] = parsed.map((item, idx) => {
    const nextStart =
      idx + 1 < parsed.length
        ? parsed[idx + 1].startMs
        : Math.max(item.startMs + 3200, durationMs || item.startMs + 3200);
    const endMs = Math.max(item.startMs + 450, Math.min(nextStart - 60, durationMs || nextStart));
    const words =
      item.precision === "word" && item.words && item.words.length > 0
        ? item.words.map((w, wi) =>
            wi === item.words!.length - 1 ? { ...w, endMs: Math.max(w.startMs + 80, endMs) } : w
          )
        : buildWordsForLine(item.text, item.startMs, endMs);

    return {
      id: uid("line"),
      text: item.text,
      startMs: item.startMs,
      endMs,
      words,
      timingPrecision: item.precision,
    };
  });

  // Group into neat 2–4 line stanzas (splitting on gaps >= 2.6s)
  const stanzas: LyricStanza[] = [];
  let bucket: LyricLine[] = [];
  lines.forEach((line, idx) => {
    const prev = bucket[bucket.length - 1];
    const bigGap = prev ? line.startMs - prev.endMs >= 2600 : false;
    if ((bucket.length >= 4 || bigGap) && bucket.length > 0) {
      stanzas.push({
        id: uid("stanza"),
        label: `Stanza ${stanzas.length + 1}`,
        singerRole: "duet",
        lines: bucket,
      });
      bucket = [];
    }
    bucket.push(line);
    if (idx === lines.length - 1 && bucket.length > 0) {
      stanzas.push({
        id: uid("stanza"),
        label: `Stanza ${stanzas.length + 1}`,
        singerRole: "duet",
        lines: bucket,
      });
    }
  });
  return stanzas;
}

/** Parses standard SRT subtitle files (strictly line-level precision). */
export function parseSrtToStanzas(content: string): LyricStanza[] {
  const blocks = content
    .replace(/\r\n/g, "\n")
    .trim()
    .split(/\n{2,}/);
  const toMs = (s: string) => {
    const m = s.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/);
    if (!m) return null;
    return Number(m[1]) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(m[4]);
  };

  const lines: LyricLine[] = [];
  for (const b of blocks) {
    const rows = b.split("\n").map((r) => r.trim()).filter(Boolean);
    const timeRowIdx = rows.findIndex((r) => r.includes("-->"));
    if (timeRowIdx < 0) continue;
    const [rawA, rawB] = rows[timeRowIdx].split("-->");
    const startMs = toMs(rawA);
    const endMs = toMs(rawB);
    if (startMs === null || endMs === null) continue;
    const text = rows.slice(timeRowIdx + 1).join(" ").trim();
    if (!text) continue;
    lines.push({
      id: uid("line"),
      text,
      startMs,
      endMs: Math.max(startMs + 300, endMs),
      words: buildWordsForLine(text, startMs, Math.max(startMs + 300, endMs)),
      timingPrecision: "line",
    });
  }

  if (lines.length === 0) return [];
  const stanzas: LyricStanza[] = [];
  let bucket: LyricLine[] = [];
  lines.forEach((line, idx) => {
    const prev = bucket[bucket.length - 1];
    if ((bucket.length >= 4 || (prev && line.startMs - prev.endMs >= 2600)) && bucket.length > 0) {
      stanzas.push({
        id: uid("stanza"),
        label: `Stanza ${stanzas.length + 1}`,
        singerRole: "duet",
        lines: bucket,
      });
      bucket = [];
    }
    bucket.push(line);
    if (idx === lines.length - 1) {
      stanzas.push({
        id: uid("stanza"),
        label: `Stanza ${stanzas.length + 1}`,
        singerRole: "duet",
        lines: bucket,
      });
    }
  });
  return stanzas;
}

/** Auto-detect LRC, SRT, or plain text lyrics and parse cleanly. */
export function smartImportLyrics(
  content: string,
  filename: string,
  durationMs: number
): { stanzas: LyricStanza[]; format: "lrc" | "srt" | "txt" } {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".srt") || /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(content)) {
    const stanzas = parseSrtToStanzas(content);
    if (stanzas.length > 0) return { stanzas, format: "srt" };
  }
  if (lower.endsWith(".lrc") || /^\[\d{1,3}:\d{2}(?:[.,]\d{1,3})?\]/m.test(content)) {
    const stanzas = parseLrcToStanzas(content, durationMs);
    if (stanzas.length > 0) return { stanzas, format: "lrc" };
  }
  const stanzas = distributeLyricsToStanzas(content, durationMs || 180000).map((s) => ({
    ...s,
    singerRole: "duet" as const,
    lines: s.lines.map((l) => ({ ...l, timingPrecision: "line" as const })),
  }));
  return { stanzas, format: "txt" };
}
