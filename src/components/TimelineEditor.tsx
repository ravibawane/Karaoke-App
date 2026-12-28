import { useEffect, useMemo, useRef, useState } from "react";
import {
  Eye,
  EyeOff,
  Lock,
  Magnet,
  Unlock,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { resolveLineStyle } from "../lib/canvasRenderer";
import { formatMs, formatRulerMs } from "../lib/timeFormat";
import type {
  BrandingSettings,
  LyricStanza,
  LyricStyle,
  OverlayTextItem,
  SelectedElementType,
  TrackStates,
} from "../types/karaoke";

interface TimelineEditorProps {
  hasAudio: boolean;
  durationMs: number;
  currentTimeMs: number;
  waveformPeaks: Float32Array | null;
  bgmName: string | null;
  bgmOffsetMs: number;
  stanzas: LyricStanza[];
  style: LyricStyle;
  branding: BrandingSettings;
  overlays: OverlayTextItem[];
  trackStates: TrackStates;
  onToggleTrackProp: (track: keyof TrackStates, prop: "visible" | "locked") => void;
  selectedLineId: string | null;
  selectedOverlayId: string | null;
  onSelectLine: (id: string) => void;
  onSelectOverlay: (id: string) => void;
  onSelectElement: (el: SelectedElementType) => void;
  onSeekMs: (ms: number) => void;
  onUpdateLineTiming: (lineId: string, startMs: number, endMs: number) => void;
}

const MIN_TIMELINE_PX = 800;

export function TimelineEditor({
  hasAudio,
  durationMs,
  currentTimeMs,
  waveformPeaks,
  bgmName,
  bgmOffsetMs,
  stanzas,
  style,
  branding,
  overlays,
  trackStates,
  onToggleTrackProp,
  selectedLineId,
  selectedOverlayId,
  onSelectLine,
  onSelectOverlay,
  onSelectElement,
  onSeekMs,
  onUpdateLineTiming,
}: TimelineEditorProps) {
  const [heightPx, setHeightPx] = useState(215);
  const [zoom, setZoom] = useState(1.2);
  const [snapEnabled, setSnapEnabled] = useState(true);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragClipRef = useRef<{
    lineId: string;
    mode: "move" | "start" | "end";
    startX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const effectiveDuration = Math.max(10000, durationMs || 60000);
  const totalWidth = Math.max(MIN_TIMELINE_PX, Math.round((effectiveDuration / 1000) * 32 * zoom));
  const msToPx = (ms: number) => (ms / effectiveDuration) * totalWidth;
  const pxToMs = (px: number) => (px / totalWidth) * effectiveDuration;

  const flatClips = useMemo(() => {
    const out: Array<{
      id: string;
      text: string;
      startMs: number;
      endMs: number;
      color: string;
    }> = [];
    for (const s of stanzas) {
      for (const l of s.lines) {
        const resolved = resolveLineStyle(s, l, style);
        out.push({
          id: l.id,
          text: l.text,
          startMs: l.startMs,
          endMs: l.endMs,
          color: resolved.activeColor,
        });
      }
    }
    return out;
  }, [stanzas, style]);

  const interludeGaps = useMemo(() => {
    const gaps: Array<{ startMs: number; endMs: number }> = [];
    const minMs = Math.max(2000, style.interludeThresholdSec * 1000);
    for (let i = 0; i < stanzas.length - 1; i++) {
      const last = stanzas[i].lines[stanzas[i].lines.length - 1];
      const next = stanzas[i + 1].lines[0];
      if (last && next && next.startMs - last.endMs >= minMs) {
        gaps.push({ startMs: last.endMs, endMs: next.startMs });
      }
    }
    return gaps;
  }, [stanzas, style.interludeThresholdSec]);

  const selectedClip = flatClips.find((c) => c.id === selectedLineId) ?? null;

  // Draw crisp #34D399 waveform (cap backing store width so long/zoomed songs never turn blank)
  useEffect(() => {
    const c = waveCanvasRef.current;
    if (!c) return;
    const renderW = Math.min(12000, Math.max(800, totalWidth));
    c.width = renderW;
    c.height = 38;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!waveformPeaks || waveformPeaks.length === 0) return;

    ctx.fillStyle = trackStates.audio.visible ? "#34D399" : "#303442";
    const mid = c.height / 2;
    const barStep = Math.max(2, renderW / waveformPeaks.length);
    for (let i = 0; i < waveformPeaks.length; i++) {
      const x = (i / waveformPeaks.length) * renderW;
      const amp = Math.max(1.5, waveformPeaks[i] * (c.height * 0.44));
      ctx.fillRect(x, mid - amp, Math.max(1, barStep * 0.65), amp * 2);
    }
  }, [waveformPeaks, totalWidth, trackStates.audio.visible]);

  // Auto-follow the playhead horizontally so the progress bar never scrolls out of sight
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || dragClipRef.current) return;
    const playX = msToPx(currentTimeMs);
    const viewW = scroller.clientWidth;
    if (viewW <= 0) return;
    const leftEdge = scroller.scrollLeft;
    const rightEdge = leftEdge + viewW;
    if (playX > rightEdge - 48 || playX < leftEdge + 24) {
      scroller.scrollLeft = Math.max(0, playX - viewW * 0.25);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTimeMs, totalWidth]);

  const snapMs = (target: number, ignoreId: string): number => {
    if (!snapEnabled) return Math.round(target);
    const thresholdMs = pxToMs(8);
    const candidates = [currentTimeMs];
    for (const clip of flatClips) {
      if (clip.id === ignoreId) continue;
      candidates.push(clip.startMs, clip.endMs);
    }
    for (const c of candidates) {
      if (Math.abs(target - c) <= thresholdMs) return Math.round(c);
    }
    return Math.round(target);
  };

  const handleTimelinePointerMove = (e: PointerEvent) => {
    const d = dragClipRef.current;
    if (!d) return;
    const deltaMs = pxToMs(e.clientX - d.startX);
    if (d.mode === "move") {
      const dur = d.origEnd - d.origStart;
      const rawStart = Math.max(0, Math.min(effectiveDuration - dur, d.origStart + deltaMs));
      const snapped = snapMs(rawStart, d.lineId);
      onUpdateLineTiming(d.lineId, snapped, snapped + dur);
    } else if (d.mode === "start") {
      const raw = Math.max(0, Math.min(d.origEnd - 250, d.origStart + deltaMs));
      onUpdateLineTiming(d.lineId, snapMs(raw, d.lineId), d.origEnd);
    } else {
      const raw = Math.max(d.origStart + 250, Math.min(effectiveDuration, d.origEnd + deltaMs));
      onUpdateLineTiming(d.lineId, d.origStart, snapMs(raw, d.lineId));
    }
  };

  useEffect(() => {
    const up = () => {
      dragClipRef.current = null;
    };
    window.addEventListener("pointermove", handleTimelinePointerMove);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", handleTimelinePointerMove);
      window.removeEventListener("pointerup", up);
    };
  });

  const handleResizeTimeline = (e: React.PointerEvent) => {
    const startY = e.clientY;
    const startH = heightPx;
    const move = (ev: PointerEvent) => {
      const next = Math.max(150, Math.min(360, startH + (startY - ev.clientY)));
      setHeightPx(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const handleRulerSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(totalWidth, e.clientX - rect.left));
    onSeekMs(pxToMs(x));
  };

  const tickStepSec = zoom >= 3 ? 2 : zoom >= 1.5 ? 5 : 10;
  const ticks: number[] = [];
  for (let s = 0; s * 1000 <= effectiveDuration; s += tickStepSec) {
    ticks.push(s * 1000);
  }

  const tracks: Array<{
    id: keyof TrackStates;
    label: string;
    rowH: string;
  }> = [
    { id: "intro", label: "Intro / Outro", rowH: "h-6" },
    { id: "watermark", label: "Watermark", rowH: "h-6" },
    { id: "overlay", label: "Overlays", rowH: "h-6" },
    { id: "lyrics", label: "Lyrics", rowH: "h-9" },
    { id: "background", label: "Background", rowH: "h-6" },
    { id: "audio", label: "Audio", rowH: "h-10" },
    { id: "bgm", label: "Bed / BGM", rowH: "h-6" },
  ];

  return (
    <section
      style={{ height: heightPx }}
      className="shrink-0 bg-[#191C25] border-t border-[#303442] flex flex-col select-none"
    >
      {/* Top Resize Grip */}
      <div
        onPointerDown={handleResizeTimeline}
        title="Drag to resize timeline"
        className="h-1.5 shrink-0 cursor-ns-resize bg-[#141720] hover:bg-[#8B5CF6]/50 transition-colors"
      />

      {/* Timeline Toolbar */}
      <div className="h-8 shrink-0 px-3 border-b border-[#303442] flex items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-[#F8FAFC] uppercase tracking-wider">Timeline</span>
          {selectedClip && (
            <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-[#303442] font-mono">
              <span className="text-[#A1A1AA]">Start</span>
              <input
                type="number"
                step={50}
                value={Math.round(selectedClip.startMs)}
                onChange={(e) =>
                  onUpdateLineTiming(
                    selectedClip.id,
                    Math.max(0, Number(e.target.value) || 0),
                    Math.max((Number(e.target.value) || 0) + 200, selectedClip.endMs)
                  )
                }
                className="w-16 h-5 px-1 rounded bg-[#222632] border border-[#303442] text-[#F8FAFC]"
              />
              <span className="text-[#A1A1AA]">End</span>
              <input
                type="number"
                step={50}
                value={Math.round(selectedClip.endMs)}
                onChange={(e) =>
                  onUpdateLineTiming(
                    selectedClip.id,
                    selectedClip.startMs,
                    Math.max(selectedClip.startMs + 200, Number(e.target.value) || 0)
                  )
                }
                className="w-16 h-5 px-1 rounded bg-[#222632] border border-[#303442] text-[#F8FAFC]"
              />
              <span className="text-[#A1A1AA]">ms</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="Snap to playhead & clip edges"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`h-5 px-2 rounded flex items-center gap-1 border cursor-pointer ${
              snapEnabled
                ? "bg-[#8B5CF6]/20 border-[#8B5CF6]/50 text-[#A78BFA]"
                : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
            }`}
          >
            <Magnet className="w-3 h-3" />
            Snap
          </button>

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.35).toFixed(2))))}
            className="w-6 h-5 rounded bg-[#222632] border border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <span className="font-mono text-[#A1A1AA] w-8 text-center">{zoom.toFixed(1)}×</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(5, Number((z + 0.35).toFixed(2))))}
            className="w-6 h-5 rounded bg-[#222632] border border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Multitrack Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Headers */}
        <div className="w-36 shrink-0 border-r border-[#303442] bg-[#141720] overflow-y-hidden">
          <div className="h-5 border-b border-[#303442] px-2 text-[9px] font-mono text-[#A1A1AA] flex items-center">
            {formatMs(currentTimeMs)}
          </div>
          {tracks.map((tr) => {
            const state = trackStates[tr.id];
            return (
              <div
                key={tr.id}
                className={`${tr.rowH} px-2 border-b border-[#303442]/60 flex items-center justify-between text-[10px]`}
              >
                <span className={`truncate ${state.visible ? "text-[#F8FAFC]" : "text-[#A1A1AA]/50"}`}>
                  {tr.label}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title={state.visible ? "Hide track" : "Show track"}
                    onClick={() => onToggleTrackProp(tr.id, "visible")}
                    className="text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    {state.visible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5 text-[#FB7185]" />}
                  </button>
                  <button
                    type="button"
                    title={state.locked ? "Unlock track" : "Lock track"}
                    onClick={() => onToggleTrackProp(tr.id, "locked")}
                    className="text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
                  >
                    {state.locked ? <Lock className="w-2.5 h-2.5 text-amber-400" /> : <Unlock className="w-2.5 h-2.5 opacity-60" />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Scrollable Lanes */}
        <div ref={scrollRef} className="flex-1 min-w-0 overflow-x-auto overflow-y-auto bg-[#0D0F15] relative">
          <div style={{ width: totalWidth }} className="relative min-h-full">
            {/* Time Ruler */}
            <div
              onClick={handleRulerSeek}
              className="h-5 border-b border-[#303442] bg-[#141720] relative cursor-pointer overflow-hidden"
            >
              {/* Played progress tint across the ruler */}
              <div
                style={{ width: Math.max(0, Math.min(totalWidth, msToPx(currentTimeMs))) }}
                className="absolute inset-y-0 left-0 bg-[#FB7185]/22 border-r border-[#FB7185]/60 pointer-events-none"
              />
              {ticks.map((ms) => (
                <div
                  key={ms}
                  style={{ left: msToPx(ms) }}
                  className="absolute top-0 bottom-0 border-l border-[#303442] pl-1 text-[9px] font-mono text-[#A1A1AA] leading-5 pointer-events-none"
                >
                  {formatRulerMs(ms)}
                </div>
              ))}
            </div>

            {/* Intro / Outro Track */}
            <div className="h-6 border-b border-[#303442]/60 relative">
              {branding.introEnabled && (
                <div
                  style={{ left: 0, width: Math.max(24, msToPx(branding.introDurationSec * 1000)) }}
                  onClick={() => onSelectElement("intro")}
                  className="absolute top-1 bottom-1 rounded bg-[#8B5CF6]/35 border border-[#8B5CF6]/60 px-1.5 text-[9px] text-[#F8FAFC] truncate leading-4 cursor-pointer"
                >
                  Intro
                </div>
              )}
              {branding.outroEnabled && hasAudio && (
                <div
                  style={{
                    left: msToPx(Math.max(0, effectiveDuration - branding.outroDurationSec * 1000)),
                    width: Math.max(28, msToPx(branding.outroDurationSec * 1000)),
                  }}
                  onClick={() => onSelectElement("outro")}
                  className="absolute top-1 bottom-1 rounded bg-[#8B5CF6]/35 border border-[#8B5CF6]/60 px-1.5 text-[9px] text-[#F8FAFC] truncate leading-4 cursor-pointer"
                >
                  Outro
                </div>
              )}
            </div>

            {/* Watermark Track */}
            <div className="h-6 border-b border-[#303442]/60 relative">
              {(branding.watermarkText || branding.logoDataUrl) && (
                <div
                  onClick={() => onSelectElement("watermark")}
                  className="absolute inset-x-0 top-1 bottom-1 rounded bg-[#222632] border border-[#303442] px-2 text-[9px] text-[#A1A1AA] truncate leading-4 cursor-pointer"
                >
                  {branding.watermarkText || "Channel Logo"}
                </div>
              )}
            </div>

            {/* Overlays Track */}
            <div className="h-6 border-b border-[#303442]/60 relative">
              {overlays.map((ov) => (
                <div
                  key={ov.id}
                  onClick={() => {
                    onSelectOverlay(ov.id);
                    onSelectElement("overlay");
                  }}
                  style={{
                    left: msToPx(ov.startMs),
                    width: Math.max(24, msToPx(ov.endMs - ov.startMs)),
                  }}
                  className={`absolute top-1 bottom-1 rounded border px-1.5 text-[9px] truncate leading-4 cursor-pointer ${
                    selectedOverlayId === ov.id
                      ? "bg-[#A78BFA]/30 border-[#A78BFA] text-[#F8FAFC]"
                      : "bg-[#292D3B] border-[#303442] text-[#F8FAFC]"
                  }`}
                >
                  {ov.text}
                </div>
              ))}
            </div>

            {/* Lyrics Track */}
            <div className="h-9 border-b border-[#303442]/60 relative">
              {style.showInterlude &&
                interludeGaps.map((g, i) => {
                  const durSec = ((g.endMs - g.startMs) / 1000).toFixed(1);
                  const pxW = Math.max(12, msToPx(g.endMs - g.startMs));
                  return (
                    <div
                      key={`gap_${i}`}
                      title={`Instrumental Interlude (${durSec}s)`}
                      style={{
                        left: msToPx(g.startMs),
                        width: pxW,
                      }}
                      className="absolute top-1 bottom-1 rounded border border-dashed border-[#34D399]/65 bg-[#34D399]/16 text-[8.5px] font-mono font-semibold text-[#6EE7B7] flex items-center justify-center overflow-hidden px-1 pointer-events-none"
                    >
                      {pxW >= 78 ? `Interlude · ${durSec}s` : pxW >= 42 ? "Interlude" : "♪"}
                    </div>
                  );
                })}

              {flatClips.map((clip) => {
                const selected = clip.id === selectedLineId;
                const width = Math.max(18, msToPx(clip.endMs - clip.startMs));
                return (
                  <div
                    key={clip.id}
                    style={{
                      left: msToPx(clip.startMs),
                      width,
                      borderColor: selected ? "#A78BFA" : `${clip.color}88`,
                      backgroundColor: selected ? `${clip.color}40` : `${clip.color}22`,
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectLine(clip.id);
                      onSelectElement("lyrics");
                      if (trackStates.lyrics.locked) return;
                      dragClipRef.current = {
                        lineId: clip.id,
                        mode: "move",
                        startX: e.clientX,
                        origStart: clip.startMs,
                        origEnd: clip.endMs,
                      };
                    }}
                    className="absolute top-1 bottom-1 rounded border flex items-center group cursor-grab active:cursor-grabbing overflow-hidden"
                  >
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (trackStates.lyrics.locked) return;
                        onSelectLine(clip.id);
                        dragClipRef.current = {
                          lineId: clip.id,
                          mode: "start",
                          startX: e.clientX,
                          origStart: clip.startMs,
                          origEnd: clip.endMs,
                        };
                      }}
                      className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-white/40"
                    />
                    <span className="text-[10px] text-[#F8FAFC] truncate px-1 flex-1 pointer-events-none">
                      {clip.text}
                    </span>
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (trackStates.lyrics.locked) return;
                        onSelectLine(clip.id);
                        dragClipRef.current = {
                          lineId: clip.id,
                          mode: "end",
                          startX: e.clientX,
                          origStart: clip.startMs,
                          origEnd: clip.endMs,
                        };
                      }}
                      className="w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-white/40"
                    />
                  </div>
                );
              })}
            </div>

            {/* Background Track */}
            <div className="h-6 border-b border-[#303442]/60 relative">
              <div
                onClick={() => onSelectElement("background")}
                className="absolute inset-x-0 top-1 bottom-1 rounded bg-[#222632] border border-[#303442] px-2 text-[9px] text-[#A1A1AA] truncate leading-4 cursor-pointer"
              >
                {style.backgroundType} backdrop
              </div>
            </div>

            {/* Main Audio Waveform Track */}
            <div className="h-10 border-b border-[#303442]/60 relative">
              <canvas ref={waveCanvasRef} className="w-full h-full block" />
            </div>

            {/* Bed / BGM Track */}
            <div className="h-6 relative">
              {bgmName && (
                <div
                  style={{ left: msToPx(bgmOffsetMs), right: 0 }}
                  className="absolute top-1 bottom-1 rounded bg-[#34D399]/18 border border-[#34D399]/45 px-2 text-[9px] text-[#34D399] truncate leading-4"
                >
                  {bgmName}
                </div>
              )}
            </div>

            {/* Playhead #FB7185 */}
            <div
              style={{ left: Math.max(0, Math.min(totalWidth - 2, msToPx(currentTimeMs))) }}
              className="absolute top-0 bottom-0 w-[2px] bg-[#FB7185] pointer-events-none z-30 shadow-[0_0_6px_rgba(251,113,133,0.65)]"
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-[#FB7185] rotate-45 -mt-1 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
