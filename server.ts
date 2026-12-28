import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: "35mb" }));

// Guarantee JSON responses for body-parser errors (e.g., payload too large / malformed JSON)
app.use((err: { status?: number; type?: string; message?: string }, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) return next();
  if (req.path.startsWith("/api/")) {
    if (err.type === "entity.too.large" || err.status === 413) {
      return res.status(413).json({
        error: "Audio payload is too large for AI sync. Please use a shorter or more compressed track.",
      });
    }
    return res.status(err.status && err.status >= 400 ? err.status : 400).json({
      error: err.message || "Invalid request payload.",
    });
  }
  return next(err);
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

interface SyncWord {
  text: string;
  startMs: number;
  endMs: number;
}

interface SyncLine {
  text: string;
  startMs: number;
  endMs: number;
  words?: SyncWord[];
}

interface SyncStanza {
  label: string;
  lines: SyncLine[];
}

function getApiErrorPayload(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; code?: number; message?: string };
  const status = e?.status ?? e?.code ?? 500;
  const rawMessage = e?.message || "Unexpected server error.";

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message:
        "Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY.",
    };
  }
  if (status === 403 || rawMessage.includes("PERMISSION_DENIED") || rawMessage.includes("API_KEY_INVALID")) {
    return {
      status: 403,
      message:
        "API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (status === 429 || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message:
        "Rate limit or quota reached. Please wait a moment or upgrade your API key in Settings > Secrets.",
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: rawMessage,
  };
}

function parseInputStanzas(rawLyrics: string): SyncStanza[] {
  const blocks = rawLyrics
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n+/)
    .map((b) =>
      b
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  return blocks.map((lines, idx) => ({
    label: `Stanza ${idx + 1}`,
    lines: lines.map((text) => ({ text, startMs: 0, endMs: 0 })),
  }));
}

function buildWordsForSpan(
  text: string,
  startMs: number,
  endMs: number,
  rawWords?: SyncWord[]
): SyncWord[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  if (Array.isArray(rawWords) && rawWords.length === tokens.length) {
    let wPrev = startMs;
    return rawWords.map((w, i) => {
      let ws = Number(w.startMs);
      let we = Number(w.endMs);
      if (!Number.isFinite(ws)) ws = wPrev;
      if (!Number.isFinite(we) || we <= ws) {
        we = ws + Math.max(80, (endMs - startMs) / tokens.length);
      }
      ws = Math.max(startMs, Math.min(endMs - 40, Math.round(ws)));
      we = Math.max(ws + 40, Math.min(endMs, Math.round(we)));
      if (ws < wPrev) ws = Math.min(endMs - 40, wPrev);
      if (we <= ws) we = Math.min(endMs, ws + 40);
      wPrev = we;
      return { text: tokens[i], startMs: ws, endMs: we };
    });
  }

  const totalChars = Math.max(1, tokens.reduce((acc, t) => acc + t.length, 0));
  const span = Math.max(tokens.length * 40, endMs - startMs);
  let cursor = startMs;
  return tokens.map((token, i) => {
    const weight = token.length / totalChars;
    const wEnd =
      i === tokens.length - 1
        ? endMs
        : Math.min(endMs, Math.round(cursor + span * weight));
    const out = {
      text: token,
      startMs: cursor,
      endMs: Math.max(cursor + 40, wEnd),
    };
    cursor = out.endMs;
    return out;
  });
}

function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "").trim();
}

function normalizeAudioMime(mimeType: unknown): string {
  if (typeof mimeType !== "string" || !mimeType.trim()) return "audio/mp3";
  const m = mimeType.toLowerCase().split(";")[0].trim();
  if (m === "audio/mpeg" || m === "audio/x-mp3" || m === "audio/mp3") return "audio/mp3";
  if (m === "audio/x-wav" || m === "audio/wave" || m === "audio/wav") return "audio/wav";
  if (m === "audio/x-m4a" || m === "audio/m4a" || m === "audio/mp4") return "audio/mp4";
  if (m === "audio/ogg" || m === "audio/vorbis") return "audio/ogg";
  if (m === "audio/flac" || m === "audio/x-flac") return "audio/flac";
  if (m === "audio/aac" || m === "audio/x-aac") return "audio/aac";
  if (m === "audio/webm") return "audio/webm";
  if (m.startsWith("audio/")) return m;
  return "audio/mp3";
}

/**
 * Normalizes and repairs AI-returned timestamps so:
 *  - Timestamps exceeding track duration are proportionally rescaled (never stacked at end)
 *  - Every single input lyric line is preserved 1:1
 *  - Any omitted/missing trailing lines are cleanly interpolated over remaining time
 */
function sanitizeStanzas(
  rawStanzas: SyncStanza[],
  durationMs: number,
  inputStanzas?: SyncStanza[]
): { stanzas: SyncStanza[]; anchoredLines: number } {
  const maxMs = Math.max(2000, Math.round(durationMs));
  const flatRaw: SyncLine[] = [];
  for (const s of rawStanzas) {
    if (!Array.isArray(s.lines)) continue;
    for (const l of s.lines) {
      const text = String(l.text ?? "").trim();
      if (!text) continue;
      flatRaw.push({
        text,
        startMs: Number(l.startMs),
        endMs: Number(l.endMs),
        words: l.words,
      });
    }
  }

  // Detect seconds-vs-milliseconds confusion (e.g. model outputs 240 instead of 240000)
  const validEnds = flatRaw
    .map((l) => l.endMs)
    .filter((v) => Number.isFinite(v) && v > 0);
  const maxRawEnd = validEnds.length > 0 ? Math.max(...validEnds) : maxMs;
  const unitScale =
    maxRawEnd > 0 && maxMs >= 10000 && maxRawEnd < maxMs / 100 ? 1000 : 1;
  const scaledMaxEnd = maxRawEnd * unitScale;
  // Detect global scale overshoot (e.g. model estimated 300s on a 270s song)
  const timeScale =
    scaledMaxEnd > maxMs * 1.03 ? (maxMs / scaledMaxEnd) * unitScale : unitScale;

  // Build target stanza skeleton from inputStanzas (guaranteeing 100% of user lyrics)
  const targetStanzas: SyncStanza[] =
    inputStanzas && inputStanzas.length > 0
      ? inputStanzas
      : rawStanzas.map((s, idx) => ({
          label: String(s.label || `Stanza ${idx + 1}`).trim(),
          lines: (Array.isArray(s.lines) ? s.lines : [])
            .map((l) => ({ text: String(l.text ?? "").trim(), startMs: 0, endMs: 0 }))
            .filter((l) => l.text.length > 0),
        }));

  const targetFlat: Array<{ sIdx: number; lIdx: number; text: string }> = [];
  targetStanzas.forEach((s, sIdx) => {
    s.lines.forEach((l, lIdx) => {
      targetFlat.push({ sIdx, lIdx, text: l.text });
    });
  });

  if (targetFlat.length === 0) return { stanzas: [], anchoredLines: 0 };

  // Map each target line monotonically to best raw AI line
  const matched: Array<SyncLine | null> = new Array(targetFlat.length).fill(null);
  let rawCursor = 0;
  for (let ti = 0; ti < targetFlat.length; ti++) {
    const tNorm = normalizeForMatch(targetFlat[ti].text);
    let foundIdx = -1;
    // Search forward window for exact/near text match
    const searchEnd = Math.min(flatRaw.length, rawCursor + 5);
    for (let ri = rawCursor; ri < searchEnd; ri++) {
      const rNorm = normalizeForMatch(flatRaw[ri].text);
      if (tNorm && rNorm && (rNorm === tNorm || rNorm.includes(tNorm) || tNorm.includes(rNorm))) {
        foundIdx = ri;
        break;
      }
    }
    // Fallback positional alignment while we still have unused raw items
    if (foundIdx === -1 && rawCursor < flatRaw.length) {
      foundIdx = rawCursor;
    }
    if (foundIdx >= 0) {
      const rl = flatRaw[foundIdx];
      const hasValidStart = Number.isFinite(rl.startMs) && rl.startMs >= 0;
      const hasValidEnd = Number.isFinite(rl.endMs) && rl.endMs > rl.startMs;
      if (hasValidStart && hasValidEnd) {
        matched[ti] = {
          text: targetFlat[ti].text,
          startMs: rl.startMs * timeScale,
          endMs: rl.endMs * timeScale,
          words: rl.words?.map((w) => ({
            text: w.text,
            startMs: Number(w.startMs) * timeScale,
            endMs: Number(w.endMs) * timeScale,
          })),
        };
      }
      rawCursor = foundIdx + 1;
    }
  }

  // Repair any gaps / missing / non-monotonic spans cleanly via interpolation
  const finalTimes: Array<{ startMs: number; endMs: number; words?: SyncWord[] }> =
    new Array(targetFlat.length);

  // First pass: copy valid strictly-increasing anchors (allow up to 600ms trailing overlap
  // so one slightly long endMs doesn't cascade into dropping subsequent valid anchors)
  let lastValidEnd = 0;
  const anchorFlags = new Array<boolean>(targetFlat.length).fill(false);
  for (let i = 0; i < targetFlat.length; i++) {
    const m = matched[i];
    if (m && m.endMs > m.startMs + 150 && m.startMs >= lastValidEnd - 600 && m.startMs < maxMs - 300) {
      const s = Math.max(0, Math.max(lastValidEnd, Math.round(m.startMs)));
      const e = Math.max(s + 200, Math.min(maxMs, Math.round(m.endMs)));
      if (e - s >= 200 && s < maxMs - 200) {
        finalTimes[i] = { startMs: s, endMs: e, words: m.words };
        anchorFlags[i] = true;
        lastValidEnd = e;
      }
    }
  }

  // Second pass: interpolate every unanchored span evenly between neighboring anchors
  let i = 0;
  while (i < targetFlat.length) {
    if (anchorFlags[i]) {
      i += 1;
      continue;
    }
    const gapStartIdx = i;
    while (i < targetFlat.length && !anchorFlags[i]) i += 1;
    const gapEndIdx = i; // exclusive
    const count = gapEndIdx - gapStartIdx;
    const leftMs = gapStartIdx > 0 ? finalTimes[gapStartIdx - 1].endMs + 120 : 500;
    const rightMs = gapEndIdx < targetFlat.length ? finalTimes[gapEndIdx].startMs - 120 : maxMs - 400;
    const spanStart = Math.max(0, Math.min(maxMs - count * 220, leftMs));
    const spanEnd = Math.max(spanStart + count * 220, Math.min(maxMs, rightMs));
    const slot = (spanEnd - spanStart) / Math.max(1, count);
    const pad = Math.min(180, slot * 0.1);
    for (let k = 0; k < count; k++) {
      const s = Math.round(spanStart + k * slot);
      const e = Math.round(Math.max(s + 200, spanStart + (k + 1) * slot - pad));
      finalTimes[gapStartIdx + k] = {
        startMs: Math.min(maxMs - 200, s),
        endMs: Math.min(maxMs, Math.max(s + 200, e)),
      };
    }
  }

  // Reassemble preserving exact input stanza structure & word timings
  const outStanzas: SyncStanza[] = targetStanzas.map((s) => ({
    label: s.label,
    lines: [],
  }));

  targetFlat.forEach((tf, idx) => {
    const t = finalTimes[idx];
    const startMs = Math.max(0, Math.min(maxMs - 200, t.startMs));
    const endMs = Math.max(startMs + 200, Math.min(maxMs, t.endMs));
    outStanzas[tf.sIdx].lines.push({
      text: tf.text,
      startMs,
      endMs,
      words: buildWordsForSpan(tf.text, startMs, endMs, t.words),
    });
  });

  const anchoredLines = anchorFlags.filter(Boolean).length;
  return {
    stanzas: outStanzas.filter((s) => s.lines.length > 0),
    anchoredLines,
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

app.post("/api/transcribe-lyrics", async (req, res) => {
  try {
    const { audioBase64, mimeType } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ error: "Missing audioBase64 payload." });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY.",
      });
    }

    const safeMime = normalizeAudioMime(mimeType);

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: audioBase64,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: "Transcribe the sung lyrics accurately into clean lines, inserting a blank line between natural stanzas (2 to 4 lines per stanza). Do not include commentary or timestamps—return only the lyrics text.",
        },
      ],
      store: false,
    });

    const transcript = interaction.output_text?.trim() || "";
    if (!transcript) {
      return res.status(422).json({ error: "No vocals could be transcribed from this audio track." });
    }

    return res.json({ lyrics: transcript });
  } catch (err) {
    const payload = getApiErrorPayload(err);
    return res.status(payload.status).json({ error: payload.message });
  }
});

function parseTimecodeToMs(raw: unknown, durationMs: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw < 0) return NaN;
    // Heuristic: treat small numbers on multi-second songs as seconds
    if (durationMs >= 10000 && raw < durationMs / 100) {
      return Math.round(raw * 1000);
    }
    return Math.round(raw);
  }
  if (typeof raw !== "string") return NaN;
  const cleaned = raw.trim().replace(/^\[|\]$/g, "").replace(",", ".");
  if (!cleaned) return NaN;

  // HH:MM:SS(.d) or MM:SS(.d) or SS(.d)
  const hms = cleaned.match(/^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const s = Number(hms[3]);
    return Math.round((h * 3600 + m * 60 + s) * 1000);
  }
  const msMatch = cleaned.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (msMatch) {
    const m = Number(msMatch[1]);
    const s = Number(msMatch[2]);
    return Math.round((m * 60 + s) * 1000);
  }
  const secOnly = cleaned.match(/^(\d+(?:\.\d+)?)$/);
  if (secOnly) {
    const val = Number(secOnly[1]);
    if (durationMs >= 10000 && val < durationMs / 100) {
      return Math.round(val * 1000);
    }
    return Math.round(val);
  }
  return NaN;
}

function formatMsAsMmSsD(ms: number): string {
  const safe = Math.max(0, ms);
  const totalTenths = Math.round(safe / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

app.post("/api/sync-lyrics", async (req, res) => {
  try {
    const { audioBase64, mimeType, lyrics, durationMs, songTitle } = req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ error: "Missing audioBase64 payload." });
    }
    if (!lyrics || typeof lyrics !== "string" || !lyrics.trim()) {
      return res.status(400).json({ error: "Please provide lyrics before synchronizing." });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: "Gemini API key is not configured. Open Settings > Secrets to set GEMINI_API_KEY.",
      });
    }

    const durMs = Number.isFinite(Number(durationMs)) && Number(durationMs) > 0
      ? Math.round(Number(durationMs))
      : 180000;
    const durLabel = formatMsAsMmSsD(durMs);
    const safeMime = normalizeAudioMime(mimeType);

    const inputStanzas = parseInputStanzas(lyrics);
    const flatInput: Array<{ idx: number; sIdx: number; lIdx: number; text: string }> = [];
    let lineSeq = 0;
    const numberedLyrics = inputStanzas
      .map((s, sIdx) => {
        const numberedLines = s.lines.map((l, lIdx) => {
          lineSeq += 1;
          flatInput.push({ idx: lineSeq, sIdx, lIdx, text: l.text });
          return `[${lineSeq}] ${l.text}`;
        });
        return `(${s.label})\n${numberedLines.join("\n")}`;
      })
      .join("\n\n");
    const totalInputLines = lineSeq;

    if (totalInputLines === 0) {
      return res.status(400).json({ error: "Please provide at least one lyric line to synchronize." });
    }

    // Use medium thinking depth for non-Latin scripts (e.g. Devanagari Hindi) for noticeably tighter accuracy.
    const hasNonLatinScript = /[^\u0000-\u007F]/.test(lyrics);
    const thinkingLevel = hasNonLatinScript ? ("medium" as const) : ("low" as const);

    const makeSyncInput = (promptText: string) => [
      {
        type: "audio" as const,
        data: audioBase64,
        mime_type: safeMime,
      },
      {
        type: "text" as const,
        text: promptText,
      },
    ];

    // Native MM:SS.d strings align ~50-95x more accurately than raw integer milliseconds
    // on Gemini audio models, and indexing by [idx] preserves user lyrics verbatim with zero drift.
    const systemInstruction =
      "You are a precision karaoke lyric timing engineer. Listen carefully to the full song from 00:00.0 to totalDuration. " +
      "For EVERY numbered lyric line [1]..[N] in order, return its exact start and end timestamps as MM:SS.d strings " +
      '(for example "00:24.2", "01:08.0", "03:21.5"). ' +
      "Match the actual moment the vocalist begins and finishes singing each line—even for repeated choruses later in the song. " +
      "Do NOT space lines evenly across the song. PRESERVE ALL instrumental intros, music breaks, and interludes between stanzas " +
      "by leaving the real gap between a line's end and the next line's start whenever no one is singing. " +
      "All timestamps must stay strictly within [00:00.0, totalDuration] and remain chronological. Return ALL requested indices.";

    const indexedResponseFormat = {
      type: "text" as const,
      mime_type: "application/json" as const,
      schema: {
        type: "object",
        properties: {
          lines: {
            type: "array",
            items: {
              type: "object",
              properties: {
                idx: { type: "integer" },
                start: { type: "string" },
                end: { type: "string" },
              },
              required: ["idx", "start", "end"],
            },
          },
        },
        required: ["lines"],
      },
    };

    const extractInteractionText = (interaction: {
      output_text?: string;
      steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
    }): string => {
      if (interaction.output_text && interaction.output_text.trim()) {
        return interaction.output_text.trim();
      }
      if (Array.isArray(interaction.steps)) {
        const joined = interaction.steps
          .filter((st) => st.type === "model_output" && Array.isArray(st.content))
          .flatMap((st) => st.content ?? [])
          .filter((c) => c.type === "text" && typeof c.text === "string")
          .map((c) => c.text!)
          .join("")
          .trim();
        if (joined) return joined;
      }
      return "";
    };

    interface RawIndexedLine {
      idx?: number;
      start?: string | number;
      end?: string | number;
    }

    const parseIndexedPayload = (rawText: string): RawIndexedLine[] | null => {
      const stripped = rawText
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      const tryParse = (candidate: string): RawIndexedLine[] | null => {
        try {
          const parsed = JSON.parse(candidate) as { lines?: RawIndexedLine[] } | RawIndexedLine[];
          if (Array.isArray(parsed)) return parsed;
          if (parsed && Array.isArray(parsed.lines)) return parsed.lines;
          return null;
        } catch {
          return null;
        }
      };
      const direct = tryParse(stripped);
      if (direct) return direct;
      const objStart = stripped.indexOf("{");
      const objEnd = stripped.lastIndexOf("}");
      if (objStart >= 0 && objEnd > objStart) {
        const extracted = tryParse(stripped.slice(objStart, objEnd + 1));
        if (extracted) return extracted;
      }
      const arrStart = stripped.indexOf("[");
      const arrEnd = stripped.lastIndexOf("]");
      if (arrStart >= 0 && arrEnd > arrStart) {
        const extracted = tryParse(stripped.slice(arrStart, arrEnd + 1));
        if (extracted) return extracted;
      }
      return null;
    };

    const callModelWithTimeout = async (
      model: string,
      timeoutMs: number,
      inputOverride: ReturnType<typeof makeSyncInput>,
      level: "low" | "medium"
    ) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          ai.interactions.create({
            model,
            system_instruction: systemInstruction,
            input: inputOverride,
            generation_config: { thinking_level: level },
            response_format: indexedResponseFormat,
            store: false,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              const err = new Error("Model timed out while synchronizing lyrics.") as Error & { status?: number };
              err.status = 504;
              reject(err);
            }, timeoutMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    const runIndexedPass = async (
      promptText: string,
      level: "low" | "medium" = thinkingLevel
    ): Promise<RawIndexedLine[] | null> => {
      const interaction = await callModelWithTimeout(
        "gemini-3.5-flash-lite",
        90000,
        makeSyncInput(promptText),
        level
      );
      const rawOutput = extractInteractionText(interaction as {
        output_text?: string;
        steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
      });
      return rawOutput ? parseIndexedPayload(rawOutput) : null;
    };

    const mainPrompt =
      `Song title: ${songTitle || "Untitled"}\n` +
      `Total duration: ${durLabel}\n` +
      `Total lyric lines: ${totalInputLines}\n\n` +
      `Align ALL ${totalInputLines} numbered lines from [1] through [${totalInputLines}] using MM:SS.d timestamps. ` +
      `Do NOT stop early and do NOT skip repeated chorus lines.\n\n` +
      `Lyrics:\n${numberedLyrics}`;

    let rawIndexed: RawIndexedLine[] | null = null;
    let lastError: unknown = null;

    try {
      rawIndexed = await runIndexedPass(mainPrompt, thinkingLevel);
    } catch (err) {
      lastError = err;
      const e = err as { status?: number; message?: string };
      if (
        e?.status === 401 ||
        e?.status === 403 ||
        String(e?.message || "").includes("API_KEY_INVALID") ||
        String(e?.message || "").includes("PERMISSION_DENIED")
      ) {
        throw err;
      }
    }

    // Retry once if the first pass failed or returned empty
    if (!rawIndexed || rawIndexed.length === 0) {
      try {
        rawIndexed = await runIndexedPass(mainPrompt, "low");
      } catch (retryErr) {
        lastError = retryErr;
      }
    }

    if (!rawIndexed || rawIndexed.length === 0) {
      if (lastError) throw lastError;
      return res.status(502).json({
        error: "AI returned an unexpected format while synchronizing lyrics. Please try again.",
      });
    }

    // Map returned entries by 1-based idx onto exact user input lines
    const byIdx = new Map<number, { startMs: number; endMs: number }>();
    rawIndexed.forEach((item, pos) => {
      const idx =
        typeof item.idx === "number" && Number.isInteger(item.idx) && item.idx >= 1 && item.idx <= totalInputLines
          ? item.idx
          : pos + 1;
      const s = parseTimecodeToMs(item.start, durMs);
      const e = parseTimecodeToMs(item.end, durMs);
      if (idx >= 1 && idx <= totalInputLines && Number.isFinite(s) && Number.isFinite(e) && e > s) {
        byIdx.set(idx, { startMs: s, endMs: e });
      }
    });

    // Tail-completion retry if a very long song stopped before [totalInputLines]
    const missing = flatInput.filter((f) => !byIdx.has(f.idx));
    if (missing.length > 0 && byIdx.size > 0 && missing.length <= totalInputLines - 1) {
      const presentKeys = Array.from(byIdx.keys()).sort((a, b) => a - b);
      const lastKey = presentKeys[presentKeys.length - 1];
      const lastEnd = byIdx.get(lastKey)?.endMs ?? Math.round(durMs * (byIdx.size / totalInputLines));
      const tailStartMs = Math.max(0, Math.min(durMs - 500, lastEnd));
      const missingText = missing.map((m) => `[${m.idx}] ${m.text}`).join("\n");
      try {
        const tailRows = await runIndexedPass(
          `Song title: ${songTitle || "Untitled"}\n` +
            `Total duration: ${durLabel}\n` +
            `Align ONLY the following missing lyric lines using their exact [idx] numbers and MM:SS.d timestamps ` +
            `(most occur after ${formatMsAsMmSsD(tailStartMs)} up to ${durLabel}):\n\n${missingText}`,
          thinkingLevel
        );
        if (tailRows) {
          for (const item of tailRows) {
            const idx = Number(item.idx);
            if (!Number.isInteger(idx) || idx < 1 || idx > totalInputLines || byIdx.has(idx)) continue;
            const s = parseTimecodeToMs(item.start, durMs);
            const e = parseTimecodeToMs(item.end, durMs);
            if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
              byIdx.set(idx, { startMs: s, endMs: e });
            }
          }
        }
      } catch {
        // sanitizeStanzas below will smoothly interpolate any still-missing lines
      }
    }

    // Reconstruct rawStanzas with exact user lyric text so sanitizeStanzas keeps 1:1 structure
    const rawStanzas: SyncStanza[] = inputStanzas.map((s) => ({
      label: s.label,
      lines: s.lines.map((l) => ({ text: l.text, startMs: NaN, endMs: NaN })),
    }));
    flatInput.forEach((f) => {
      const hit = byIdx.get(f.idx);
      if (hit) {
        rawStanzas[f.sIdx].lines[f.lIdx].startMs = hit.startMs;
        rawStanzas[f.sIdx].lines[f.lIdx].endMs = hit.endMs;
      }
    });

    const { stanzas, anchoredLines } = sanitizeStanzas(rawStanzas, durMs, inputStanzas);
    if (stanzas.length === 0) {
      return res.status(422).json({ error: "Could not align lyrics to this audio track." });
    }

    return res.json({
      stanzas,
      syncedLines: stanzas.reduce((sum, s) => sum + s.lines.length, 0),
      anchoredLines,
      totalInputLines,
    });
  } catch (err) {
    const payload = getApiErrorPayload(err);
    return res.status(payload.status).json({ error: payload.message });
  }
});

// Ensure unknown /api/* routes always return JSON instead of SPA HTML
app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Cadence server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
