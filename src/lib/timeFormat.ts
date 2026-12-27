import type { LyricLine, LyricStanza, SyncWord } from "../types/karaoke";

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

/** Format milliseconds as mm:ss.mmm */
export function formatMs(ms: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = safe % 1000;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

/** Compact ruler label mm:ss or mm:ss.m */
export function formatRulerMs(ms: number, showDecimal = false): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (showDecimal) {
    const tenths = Math.floor((safe % 1000) / 100);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Parse mm:ss.mmm or ss.mmm or raw ms */
export function parseTimecode(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  const mmss = s.match(/^(\d+):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (mmss) {
    const mins = Number(mmss[1]);
    const secs = Number(mmss[2]);
    const msStr = (mmss[3] || "0").padEnd(3, "0");
    return mins * 60000 + secs * 1000 + Number(msStr);
  }
  const secOnly = s.match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if (secOnly) {
    const secs = Number(secOnly[1]);
    const msStr = (secOnly[2] || "0").padEnd(3, "0");
    return secs * 1000 + Number(msStr);
  }
  return null;
}

/** Build evenly weighted word timings across a line's start/end ms */
export function buildWordsForLine(text: string, startMs: number, endMs: number): SyncWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const safeStart = Math.round(startMs);
  const safeEnd = Math.max(safeStart + tokens.length * 40, Math.round(endMs));
  const span = safeEnd - safeStart;
  const weights = tokens.map((tok) => Math.max(1.5, tok.replace(/[^a-zA-Z0-9]/g, "").length + 0.6));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = safeStart;
  return tokens.map((tok, i) => {
    const part = (weights[i] / totalWeight) * span;
    const wEnd = i === tokens.length - 1 ? safeEnd : Math.min(safeEnd, Math.round(cursor + part));
    const word: SyncWord = {
      text: tok,
      startMs: cursor,
      endMs: Math.max(cursor + 30, wEnd),
    };
    cursor = word.endMs;
    return word;
  });
}

/** Re-time words proportionally when a line is moved or resized */
export function rescaleLineWords(line: LyricLine, newStartMs: number, newEndMs: number): LyricLine {
  const s = Math.max(0, Math.round(newStartMs));
  const e = Math.max(s + 200, Math.round(newEndMs));
  const oldSpan = Math.max(1, line.endMs - line.startMs);
  const newSpan = e - s;
  const tokens = line.text.trim().split(/\s+/).filter(Boolean);

  if (line.words.length === tokens.length && tokens.length > 0) {
    let cursor = s;
    const words = line.words.map((w, i) => {
      const relStart = (w.startMs - line.startMs) / oldSpan;
      const relEnd = (w.endMs - line.startMs) / oldSpan;
      const ws = Math.max(cursor, Math.round(s + relStart * newSpan));
      const we =
        i === line.words.length - 1
          ? e
          : Math.max(ws + 30, Math.min(e, Math.round(s + relEnd * newSpan)));
      cursor = we;
      return { text: tokens[i], startMs: ws, endMs: we };
    });
    return { ...line, startMs: s, endMs: e, words };
  }

  return {
    ...line,
    startMs: s,
    endMs: e,
    words: buildWordsForLine(line.text, s, e),
  };
}

/** Parse plain lyrics text into evenly distributed stanzas across durationMs */
export function distributeLyricsToStanzas(rawLyrics: string, durationMs: number): LyricStanza[] {
  const blocks = rawLyrics
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) =>
      b
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  if (blocks.length === 0) return [];

  // Auto-split oversized single blocks into neat 4-line stanzas for two-stanza display
  const normalized: string[][] = [];
  for (const block of blocks) {
    if (block.length <= 4) {
      normalized.push(block);
    } else {
      for (let i = 0; i < block.length; i += 4) {
        normalized.push(block.slice(i, i + 4));
      }
    }
  }

  const totalLines = normalized.reduce((sum, b) => sum + b.length, 0);
  const safeDur = Math.max(8000, durationMs);
  const leadIn = Math.min(2800, Math.round(safeDur * 0.04));
  const tailOut = Math.min(2500, Math.round(safeDur * 0.04));
  const usable = Math.max(4000, safeDur - leadIn - tailOut);
  const stanzaGapTotal = Math.max(0, normalized.length - 1) * 900;
  const lineBudget = Math.max(totalLines * 1200, usable - stanzaGapTotal);
  const perLine = lineBudget / totalLines;

  let cursor = leadIn;
  return normalized.map((lines, sIdx) => {
    const outLines: LyricLine[] = lines.map((text) => {
      const startMs = Math.round(cursor);
      const endMs = Math.min(safeDur, Math.round(cursor + perLine - 180));
      cursor += perLine;
      return {
        id: uid("line"),
        text,
        startMs,
        endMs: Math.max(startMs + 400, endMs),
        words: buildWordsForLine(text, startMs, Math.max(startMs + 400, endMs)),
      };
    });
    cursor += 900;
    return {
      id: uid("stanza"),
      label: `Stanza ${sIdx + 1}`,
      lines: outLines,
    };
  });
}

export function flattenLines(stanzas: LyricStanza[]): Array<LyricLine & { stanzaId: string; stanzaIndex: number; lineIndex: number }> {
  const result: Array<LyricLine & { stanzaId: string; stanzaIndex: number; lineIndex: number }> = [];
  stanzas.forEach((stanza, sIdx) => {
    stanza.lines.forEach((line, lIdx) => {
      result.push({ ...line, stanzaId: stanza.id, stanzaIndex: sIdx, lineIndex: lIdx });
    });
  });
  return result;
}

export function stanzasToRawText(stanzas: LyricStanza[]): string {
  return stanzas.map((s) => s.lines.map((l) => l.text).join("\n")).join("\n\n");
}

/** Export SRT subtitle format for YouTube upload */
export function exportToSRT(stanzas: LyricStanza[]): string {
  const toSrtTime = (ms: number) => {
    const s = Math.max(0, Math.round(ms));
    const h = Math.floor(s / 3600000);
    const m = Math.floor((s % 3600000) / 60000);
    const sec = Math.floor((s % 60000) / 1000);
    const milli = s % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(milli).padStart(3, "0")}`;
  };
  const lines = flattenLines(stanzas);
  return lines
    .map((l, i) => `${i + 1}\n${toSrtTime(l.startMs)} --> ${toSrtTime(l.endMs)}\n${l.text}`)
    .join("\n\n");
}

/** Export WebVTT subtitle format */
export function exportToVTT(stanzas: LyricStanza[]): string {
  const toVttTime = (ms: number) => {
    const s = Math.max(0, Math.round(ms));
    const h = Math.floor(s / 3600000);
    const m = Math.floor((s % 3600000) / 60000);
    const sec = Math.floor((s % 60000) / 1000);
    const milli = s % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(milli).padStart(3, "0")}`;
  };
  const lines = flattenLines(stanzas);
  return `WEBVTT\n\n` + lines.map((l) => `${toVttTime(l.startMs)} --> ${toVttTime(l.endMs)}\n${l.text}`).join("\n\n");
}

/** Export enhanced LRC karaoke format */
export function exportToLRC(stanzas: LyricStanza[], title?: string): string {
  const toLrc = (ms: number) => {
    const s = Math.max(0, Math.round(ms));
    const m = Math.floor(s / 60000);
    const sec = Math.floor((s % 60000) / 1000);
    const cs = Math.floor((s % 1000) / 10);
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  };
  const header = title ? `[ti:${title}]\n[by:Cadence Studio]\n` : `[by:Cadence Studio]\n`;
  const lines = flattenLines(stanzas);
  return (
    header +
    lines
      .map((l) => {
        const wordsStr =
          l.words.length > 0
            ? l.words.map((w) => `<${toLrc(w.startMs)}>${w.text}`).join(" ")
            : l.text;
        return `[${toLrc(l.startMs)}]${wordsStr}`;
      })
      .join("\n")
  );
}

/** Derive backward-compatible sync status for older projects without explicit syncStatus */
export function getLineSyncStatus(line: LyricLine): "unsynced" | "ai" | "manual" | "review" {
  if (line.syncStatus) return line.syncStatus;
  if (!Number.isFinite(line.startMs) || !Number.isFinite(line.endMs) || line.endMs <= line.startMs) {
    return "unsynced";
  }
  if (line.timingPrecision === "word") return "ai";
  return "review";
}

/** Validate lyric timestamps for reversed ranges, overlaps, and out-of-bounds timings */
export function validateLyricTimings(
  stanzas: LyricStanza[],
  durationMs: number
): Map<string, string[]> {
  const issues = new Map<string, string[]>();
  const flat = flattenLines(stanzas);

  const add = (id: string, msg: string) => {
    const arr = issues.get(id) ?? [];
    arr.push(msg);
    issues.set(id, arr);
  };

  for (let i = 0; i < flat.length; i++) {
    const line = flat[i];
    if (line.syncStatus === "unsynced") continue;
    if (!Number.isFinite(line.startMs) || !Number.isFinite(line.endMs)) {
      add(line.id, "Invalid timestamp");
      continue;
    }
    if (line.startMs < 0) add(line.id, "Negative start time");
    if (line.endMs <= line.startMs) add(line.id, "End time must be after start");
    if (durationMs > 0 && line.endMs > durationMs + 50) {
      add(line.id, "Exceeds audio duration");
    }
    if (i > 0) {
      const prev = flat[i - 1];
      if (prev.syncStatus !== "unsynced" && prev.endMs > line.startMs + 20) {
        add(line.id, `Overlaps previous line by ${Math.round(prev.endMs - line.startMs)} ms`);
      }
    }
  }
  return issues;
}

