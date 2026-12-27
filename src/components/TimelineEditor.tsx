import { useEffect, useMemo, useRef, useState } from "react";
import { Minus, Plus, ZoomIn, ZoomOut } from "lucide-react";
import { resolveStanzaStyle } from "../lib/canvasRenderer";
import { flattenLines, formatMs, formatRulerMs, parseTimecode } from "../lib/timeFormat";
import type { LyricStanza, LyricStyle } from "../types/karaoke";

interface TimelineEditorProps {
  hasAudio: boolean;
  durationMs: number;
  currentTimeMs: number;
  waveformPeaks: Float32Array | null;
  bgmName: string | null;
  bgmOffsetMs: number;
  bgmMuted: boolean;
  stanzas: LyricStanza[];
  style: LyricStyle;
  selectedLineId: string | null;
  onSelectLine: (id: string | null) => void;
  onSeekMs: (ms: number) => void;
  onUpdateLineTiming: (lineId: string, startMs: number, endMs: number) => void;
}

type DragState =
  | { type: "scrub" }
  | { type: "move"; lineId: string; originX: number; origStart: number; origEnd: number }
  | { type: "start"; lineId: string; originX: number; origStart: number; origEnd: number }
  | { type: "end"; lineId: string; originX: number; origStart: number; origEnd: number };

export function TimelineEditor({
  hasAudio,
  durationMs,
  currentTimeMs,
  waveformPeaks,
  bgmName,
  bgmOffsetMs,
  bgmMuted,
  stanzas,
  style,
  selectedLineId,
  onSelectLine,
  onSeekMs,
  onUpdateLineTiming,
}: TimelineEditorProps) {
  const [pxPerSec, setPxPerSec] = useState(56);
  const [startInput, setStartInput] = useState("");
  const [endInput, setEndInput] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const flatLines = useMemo(() => flattenLines(stanzas), [stanzas]);
  const selectedLine = useMemo(
    () => flatLines.find((l) => l.id === selectedLineId) ?? null,
    [flatLines, selectedLineId]
  );

  // Map stanzaId -> resolved color for fast color-coded blocks
  const stanzaColorMap = useMemo(() => {
    const map = new Map<string, string>();
    stanzas.forEach((s) => {
      map.set(s.id, resolveStanzaStyle(s, style).activeColor);
    });
    return map;
  }, [stanzas, style]);

  // Detect interlude gap regions between consecutive stanzas
  const interludes = useMemo(() => {
    if (!style.showInterlude || stanzas.length < 2) return [];
    const minMs = Math.max(2000, style.interludeThresholdSec * 1000);
    const out: Array<{ id: string; startMs: number; endMs: number }> = [];
    for (let i = 0; i < stanzas.length - 1; i++) {
      const aLines = stanzas[i].lines;
      const bLines = stanzas[i + 1].lines;
      if (aLines.length === 0 || bLines.length === 0) continue;
      const endA = aLines[aLines.length - 1].endMs;
      const startB = bLines[0].startMs;
      if (startB - endA >= minMs) {
        out.push({ id: `${stanzas[i].id}_${stanzas[i + 1].id}`, startMs: endA, endMs: startB });
      }
    }
    return out;
  }, [stanzas, style.showInterlude, style.interludeThresholdSec]);

  useEffect(() => {
    if (selectedLine) {
      setStartInput(formatMs(selectedLine.startMs));
      setEndInput(formatMs(selectedLine.endMs));
    }
  }, [selectedLine?.id, selectedLine?.startMs, selectedLine?.endMs]);

  const safeDurMs = Math.max(durationMs, 10000);
  const trackWidth = Math.max(900, Math.round((safeDurMs / 1000) * pxPerSec) + 120);
  const msToX = (ms: number) => (ms / 1000) * pxPerSec;
  const xToMs = (x: number) => Math.max(0, Math.min(safeDurMs, Math.round((x / pxPerSec) * 1000)));

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const h = 48;
    const drawW = Math.min(trackWidth, 16000);
    if (canvas.width !== drawW || canvas.height !== h) {
      canvas.width = drawW;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, drawW, h);

    if (!waveformPeaks || waveformPeaks.length === 0) return;
    const isDark = document.documentElement.classList.contains("dark");
    ctx.fillStyle = isDark ? "rgba(245, 158, 11, 0.36)" : "rgba(217, 119, 6, 0.38)";

    const durWidth = Math.min(drawW, msToX(safeDurMs));
    const barStep = 3;
    const count = Math.floor(durWidth / barStep);
    const midY = h / 2;

    for (let i = 0; i < count; i++) {
      const ratio = i / Math.max(1, count - 1);
      const peakIdx = Math.min(waveformPeaks.length - 1, Math.floor(ratio * waveformPeaks.length));
      const amp = Math.max(0.06, waveformPeaks[peakIdx]);
      const barH = amp * (h - 6);
      ctx.fillRect(i * barStep, midY - barH / 2, 1.8, barH);
    }
  }, [waveformPeaks, trackWidth, pxPerSec, safeDurMs]);

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const drag = dragRef.current;
      const scroller = scrollRef.current;
      if (!drag || !scroller) return;

      if (drag.type === "scrub") {
        const rect = scroller.getBoundingClientRect();
        const x = ev.clientX - rect.left + scroller.scrollLeft;
        onSeekMs(xToMs(x));
        return;
      }

      const dx = ev.clientX - drag.originX;
      const dMs = Math.round((dx / pxPerSec) * 1000);
      if (drag.type === "move") {
        const len = drag.origEnd - drag.origStart;
        const newStart = Math.max(0, Math.min(safeDurMs - len, drag.origStart + dMs));
        onUpdateLineTiming(drag.lineId, newStart, newStart + len);
      } else if (drag.type === "start") {
        const newStart = Math.max(0, Math.min(drag.origEnd - 200, drag.origStart + dMs));
        onUpdateLineTiming(drag.lineId, newStart, drag.origEnd);
      } else if (drag.type === "end") {
        const newEnd = Math.min(safeDurMs, Math.max(drag.origStart + 200, drag.origEnd + dMs));
        onUpdateLineTiming(drag.lineId, drag.origStart, newEnd);
      }
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [pxPerSec, safeDurMs, onSeekMs, onUpdateLineTiming]);

  const tickStepMs = useMemo(() => {
    if (pxPerSec >= 180) return 500;
    if (pxPerSec >= 90) return 1000;
    if (pxPerSec >= 45) return 2000;
    if (pxPerSec >= 24) return 5000;
    return 10000;
  }, [pxPerSec]);

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let ms = 0; ms <= safeDurMs; ms += tickStepMs) arr.push(ms);
    return arr;
  }, [safeDurMs, tickStepMs]);

  const nudgeSelected = (field: "start" | "end" | "both", deltaMs: number) => {
    if (!selectedLine) return;
    if (field === "both") {
      const len = selectedLine.endMs - selectedLine.startMs;
      const nextStart = Math.max(0, Math.min(safeDurMs - len, selectedLine.startMs + deltaMs));
      onUpdateLineTiming(selectedLine.id, nextStart, nextStart + len);
    } else if (field === "start") {
      const nextStart = Math.max(0, Math.min(selectedLine.endMs - 200, selectedLine.startMs + deltaMs));
      onUpdateLineTiming(selectedLine.id, nextStart, selectedLine.endMs);
    } else {
      const nextEnd = Math.min(safeDurMs, Math.max(selectedLine.startMs + 200, selectedLine.endMs + deltaMs));
      onUpdateLineTiming(selectedLine.id, selectedLine.startMs, nextEnd);
    }
  };

  const commitStartInput = () => {
    if (!selectedLine) return;
    const parsed = parseTimecode(startInput);
    if (parsed !== null && parsed < selectedLine.endMs - 100) {
      onUpdateLineTiming(selectedLine.id, Math.max(0, parsed), selectedLine.endMs);
    } else {
      setStartInput(formatMs(selectedLine.startMs));
    }
  };

  const commitEndInput = () => {
    if (!selectedLine) return;
    const parsed = parseTimecode(endInput);
    if (parsed !== null && parsed > selectedLine.startMs + 100) {
      onUpdateLineTiming(selectedLine.id, selectedLine.startMs, Math.min(safeDurMs, parsed));
    } else {
      setEndInput(formatMs(selectedLine.endMs));
    }
  };

  const handleFitZoom = () => {
    const w = scrollRef.current?.clientWidth ?? 900;
    const ideal = Math.max(12, Math.min(260, Math.floor((w - 80) / (safeDurMs / 1000))));
    setPxPerSec(ideal);
  };

  return (
    <section
      aria-label="Audio and lyric timeline"
      className="h-[228px] shrink-0 flex flex-col border-t border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0B0B0E] transition-colors"
    >
      {/* Timeline Toolbar */}
      <div className="h-10 px-4 shrink-0 flex items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800/80 bg-zinc-50/50 dark:bg-[#0E0E12]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            Timeline
          </span>
          {selectedLine ? (
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <span className="text-zinc-400 dark:text-zinc-600" aria-hidden="true">·</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => nudgeSelected("start", -10)}
                  title="Nudge start -10ms"
                  className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="text"
                  value={startInput}
                  onChange={(e) => setStartInput(e.target.value)}
                  onBlur={commitStartInput}
                  onKeyDown={(e) => e.key === "Enter" && commitStartInput()}
                  aria-label="Selected line start time"
                  className="w-[82px] px-1.5 py-0.5 font-mono text-[11px] tabular-nums rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => nudgeSelected("start", 10)}
                  title="Nudge start +10ms"
                  className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              <span className="text-zinc-400 dark:text-zinc-500">→</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => nudgeSelected("end", -10)}
                  title="Nudge end -10ms"
                  className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <input
                  type="text"
                  value={endInput}
                  onChange={(e) => setEndInput(e.target.value)}
                  onBlur={commitEndInput}
                  onKeyDown={(e) => e.key === "Enter" && commitEndInput()}
                  aria-label="Selected line end time"
                  className="w-[82px] px-1.5 py-0.5 font-mono text-[11px] tabular-nums rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => nudgeSelected("end", 10)}
                  title="Nudge end +10ms"
                  className="p-1 rounded hover:bg-zinc-200/70 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              <span className="hidden md:inline font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                ({selectedLine.endMs - selectedLine.startMs} ms)
              </span>
              <button
                type="button"
                onClick={() => nudgeSelected("both", -50)}
                className="hidden lg:inline px-1.5 py-0.5 text-[11px] font-mono rounded border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
              >
                -50ms
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected("both", 50)}
                className="hidden lg:inline px-1.5 py-0.5 text-[11px] font-mono rounded border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
              >
                +50ms
              </button>
            </div>
          ) : (
            <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Click a lyric clip to adjust timing down to 1 ms
            </span>
          )}
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleFitZoom}
            className="px-2 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 rounded cursor-pointer whitespace-nowrap"
          >
            Fit
          </button>
          <button
            type="button"
            onClick={() => setPxPerSec((p) => Math.max(12, Math.round(p * 0.78)))}
            aria-label="Zoom out timeline"
            className="p-1 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={12}
            max={280}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            aria-label="Timeline zoom level"
            className="studio-slider w-20 bg-zinc-200 dark:bg-zinc-700"
          />
          <button
            type="button"
            onClick={() => setPxPerSec((p) => Math.min(280, Math.round(p * 1.28)))}
            aria-label="Zoom in timeline"
            className="p-1 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Track Area */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="w-24 shrink-0 border-r border-zinc-200 dark:border-zinc-800/80 bg-zinc-50 dark:bg-[#0E0E12] flex flex-col select-none">
          <div className="h-7 border-b border-zinc-200 dark:border-zinc-800/70 px-3 flex items-center text-[11px] font-mono text-zinc-400">
            ms
          </div>
          <div className="h-12 border-b border-zinc-200/70 dark:border-zinc-800/60 px-3 flex items-center text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Audio
          </div>
          <div className="h-14 border-b border-zinc-200/70 dark:border-zinc-800/60 px-3 flex items-center text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Lyrics
          </div>
          <div className="flex-1 px-3 flex items-center text-xs font-medium text-zinc-500 dark:text-zinc-500">
            Bed
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex-1 overflow-x-auto overflow-y-hidden relative select-none"
        >
          <div style={{ width: trackWidth }} className="h-full relative flex flex-col">
            {/* Ruler */}
            <div
              onPointerDown={(e) => {
                const scroller = scrollRef.current;
                if (!scroller) return;
                const rect = scroller.getBoundingClientRect();
                onSeekMs(xToMs(e.clientX - rect.left + scroller.scrollLeft));
                dragRef.current = { type: "scrub" };
              }}
              className="h-7 border-b border-zinc-200 dark:border-zinc-800/70 bg-zinc-50/70 dark:bg-[#101015] relative cursor-ew-resize"
            >
              {ticks.map((ms) => (
                <div
                  key={ms}
                  style={{ left: msToX(ms) }}
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                >
                  <span className="pl-1 pt-0.5 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                    {formatRulerMs(ms, tickStepMs < 1000)}
                  </span>
                  <span className="w-px h-1.5 bg-zinc-300 dark:bg-zinc-700" />
                </div>
              ))}
            </div>

            {/* Waveform Track */}
            <div
              onPointerDown={(e) => {
                const scroller = scrollRef.current;
                if (!scroller) return;
                const rect = scroller.getBoundingClientRect();
                onSeekMs(xToMs(e.clientX - rect.left + scroller.scrollLeft));
                dragRef.current = { type: "scrub" };
              }}
              className="h-12 border-b border-zinc-200/70 dark:border-zinc-800/60 relative bg-zinc-100/40 dark:bg-[#0A0A0D] cursor-pointer"
            >
              <canvas
                ref={waveCanvasRef}
                className="h-full block pointer-events-none"
              />
              {!hasAudio && (
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xs text-zinc-400 dark:text-zinc-600 pointer-events-none">
                  Upload audio to inspect waveform
                </span>
              )}
            </div>

            {/* Lyric Blocks & Interlude Gaps Track */}
            <div className="h-14 border-b border-zinc-200/70 dark:border-zinc-800/60 relative bg-zinc-50/40 dark:bg-[#0D0D11]">
              {/* Interlude markers between stanzas */}
              {interludes.map((gap) => {
                const left = msToX(gap.startMs);
                const width = Math.max(24, msToX(gap.endMs - gap.startMs));
                const sec = ((gap.endMs - gap.startMs) / 1000).toFixed(1);
                return (
                  <div
                    key={gap.id}
                    style={{ left, width }}
                    onClick={() => onSeekMs(gap.startMs + 500)}
                    title={`Interlude gap (${sec}s)`}
                    className="absolute top-3 bottom-3 rounded border border-dashed border-zinc-400/50 dark:border-zinc-600/70 bg-zinc-200/30 dark:bg-zinc-800/25 flex items-center justify-center px-1.5 overflow-hidden cursor-pointer hover:border-amber-500/60"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 truncate">
                      Interlude · {sec}s
                    </span>
                  </div>
                );
              })}

              {/* Color-coded lyric clips matching each stanza's singer role */}
              {flatLines.map((line) => {
                const left = msToX(line.startMs);
                const width = Math.max(22, msToX(line.endMs - line.startMs));
                const isSelected = line.id === selectedLineId;
                const isActive = currentTimeMs >= line.startMs && currentTimeMs <= line.endMs;
                const accent = stanzaColorMap.get(line.stanzaId) || "#f59e0b";
                return (
                  <div
                    key={line.id}
                    style={{
                      left,
                      width,
                      borderColor: isSelected ? accent : `${accent}88`,
                      backgroundColor: isSelected
                        ? `${accent}36`
                        : isActive
                        ? `${accent}26`
                        : `${accent}16`,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectLine(line.id);
                      dragRef.current = {
                        type: "move",
                        lineId: line.id,
                        originX: e.clientX,
                        origStart: line.startMs,
                        origEnd: line.endMs,
                      };
                    }}
                    className={`absolute top-2 bottom-2 rounded-md border flex items-center overflow-hidden cursor-grab active:cursor-grabbing transition-shadow ${
                      isSelected ? "shadow-sm z-10 ring-1 ring-amber-500/30" : ""
                    }`}
                    title={`${line.text} (${formatMs(line.startMs)} – ${formatMs(line.endMs)})`}
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectLine(line.id);
                        dragRef.current = {
                          type: "start",
                          lineId: line.id,
                          originX: e.clientX,
                          origStart: line.startMs,
                          origEnd: line.endMs,
                        };
                      }}
                      className="w-2 h-full shrink-0 cursor-ew-resize hover:bg-white/25"
                    />
                    <span className="text-[11px] font-medium text-zinc-900 dark:text-zinc-100 truncate px-1 pointer-events-none flex-1">
                      {line.text}
                    </span>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectLine(line.id);
                        dragRef.current = {
                          type: "end",
                          lineId: line.id,
                          originX: e.clientX,
                          origStart: line.startMs,
                          origEnd: line.endMs,
                        };
                      }}
                      className="w-2 h-full shrink-0 cursor-ew-resize hover:bg-white/25"
                    />
                  </div>
                );
              })}
            </div>

            {/* Background Music Bed Track */}
            <div className="flex-1 relative bg-zinc-100/20 dark:bg-[#09090C] flex items-center">
              {bgmName ? (
                <div
                  style={{
                    left: msToX(bgmOffsetMs),
                    width: Math.max(60, msToX(Math.max(0, safeDurMs - bgmOffsetMs))),
                  }}
                  className={`absolute top-1.5 bottom-1.5 rounded border px-2 flex items-center text-[11px] truncate ${
                    bgmMuted
                      ? "bg-zinc-200/40 dark:bg-zinc-800/40 border-zinc-300 dark:border-zinc-700 text-zinc-400 line-through"
                      : "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {bgmName}
                </div>
              ) : (
                <span className="pl-4 text-[11px] text-zinc-400 dark:text-zinc-600">
                  Add a background bed or create one from your MP3 in Audio
                </span>
              )}
            </div>

            {/* Playhead */}
            <div
              style={{ left: msToX(currentTimeMs) }}
              className="absolute top-0 bottom-0 w-px bg-amber-500 pointer-events-none z-20"
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-amber-500 rotate-45 -mt-1 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
