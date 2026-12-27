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

function sanitizeStanzas(rawStanzas: SyncStanza[], durationMs: number): SyncStanza[] {
  const maxMs = Math.max(1000, Math.round(durationMs));
  let prevEnd = 0;

  return rawStanzas
    .map((stanza, sIdx) => {
      const lines = (Array.isArray(stanza.lines) ? stanza.lines : [])
        .map((line) => {
          const text = String(line.text ?? "").trim();
          if (!text) return null;

          let startMs = Number(line.startMs);
          let endMs = Number(line.endMs);
          if (!Number.isFinite(startMs)) startMs = prevEnd;
          if (!Number.isFinite(endMs) || endMs <= startMs) endMs = startMs + 2500;

          startMs = Math.max(0, Math.min(maxMs - 200, Math.round(startMs)));
          endMs = Math.max(startMs + 200, Math.min(maxMs, Math.round(endMs)));
          if (startMs < prevEnd - 80) {
            startMs = Math.min(maxMs - 200, prevEnd);
            endMs = Math.max(startMs + 200, Math.min(maxMs, endMs));
          }
          prevEnd = endMs;

          const tokens = text.split(/\s+/).filter(Boolean);
          let words: SyncWord[] = [];
          if (Array.isArray(line.words) && line.words.length === tokens.length) {
            let wPrev = startMs;
            words = line.words.map((w, i) => {
              let ws = Number(w.startMs);
              let we = Number(w.endMs);
              if (!Number.isFinite(ws)) ws = wPrev;
              if (!Number.isFinite(we) || we <= ws) we = ws + Math.max(80, (endMs - startMs) / tokens.length);
              ws = Math.max(startMs, Math.min(endMs - 40, Math.round(ws)));
              we = Math.max(ws + 40, Math.min(endMs, Math.round(we)));
              if (ws < wPrev) ws = Math.min(endMs - 40, wPrev);
              if (we <= ws) we = Math.min(endMs, ws + 40);
              wPrev = we;
              return { text: tokens[i], startMs: ws, endMs: we };
            });
          } else {
            const totalChars = Math.max(1, tokens.reduce((acc, t) => acc + t.length, 0));
            const span = endMs - startMs;
            let cursor = startMs;
            words = tokens.map((token, i) => {
              const weight = token.length / totalChars;
              const wEnd = i === tokens.length - 1 ? endMs : Math.min(endMs, Math.round(cursor + span * weight));
              const out = { text: token, startMs: cursor, endMs: Math.max(cursor + 40, wEnd) };
              cursor = out.endMs;
              return out;
            });
          }

          return { text, startMs, endMs, words };
        })
        .filter((l): l is NonNullable<typeof l> => l !== null);

      return {
        label: String(stanza.label || `Stanza ${sIdx + 1}`).trim(),
        lines,
      };
    })
    .filter((s) => s.lines.length > 0);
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

    const safeMime =
      typeof mimeType === "string" && mimeType.startsWith("audio/")
        ? mimeType
        : "audio/mp3";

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
    const safeMime =
      typeof mimeType === "string" && mimeType.startsWith("audio/")
        ? mimeType
        : "audio/mp3";

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are a precision karaoke lyric timing engineer. Listen carefully to the supplied audio track and align every single provided lyric line—and every word inside each line—to exact millisecond timestamps (startMs, endMs) where the vocalist actually sings them. Respect blank lines in the lyrics as stanza boundaries (keeping 2 to 4 lines per stanza for clean two-stanza karaoke display). All timestamps must lie within [0, totalDurationMs] and remain strictly chronological without overlapping.",
      input: [
        {
          type: "audio",
          data: audioBase64,
          mime_type: safeMime,
        },
        {
          type: "text",
          text: `Song title: ${songTitle || "Untitled"}\nTotal track duration: ${durMs} ms (${(durMs / 1000).toFixed(2)} s)\n\nLyrics to synchronize verbatim:\n${lyrics.trim()}`,
        },
      ],
      generation_config: {
        thinking_level: "medium",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            stanzas: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  label: { type: "string" },
                  lines: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        text: { type: "string" },
                        startMs: { type: "integer" },
                        endMs: { type: "integer" },
                        words: {
                          type: "array",
                          items: {
                            type: "object",
                            properties: {
                              text: { type: "string" },
                              startMs: { type: "integer" },
                              endMs: { type: "integer" },
                            },
                            required: ["text", "startMs", "endMs"],
                          },
                        },
                      },
                      required: ["text", "startMs", "endMs"],
                    },
                  },
                },
                required: ["label", "lines"],
              },
            },
          },
          required: ["stanzas"],
        },
      },
      store: false,
    });

    const jsonStr = interaction.output_text?.trim();
    if (!jsonStr) {
      return res.status(502).json({ error: "AI returned an empty synchronization payload." });
    }

    const parsed = JSON.parse(jsonStr) as { stanzas?: SyncStanza[] };
    const stanzas = sanitizeStanzas(Array.isArray(parsed.stanzas) ? parsed.stanzas : [], durMs);
    if (stanzas.length === 0) {
      return res.status(422).json({ error: "Could not align lyrics to this audio track." });
    }

    return res.json({ stanzas });
  } catch (err) {
    const payload = getApiErrorPayload(err);
    return res.status(payload.status).json({ error: payload.message });
  }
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
