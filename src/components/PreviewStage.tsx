import { useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  FastForward,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Rewind,
  Shield,
  SkipBack,
  Upload,
  ZoomIn,
  ZoomOut,
  Music,
} from "lucide-react";
import {
  getActiveSongSection,
  renderKaraokeFrame,
  type RenderedElementBounds,
} from "../lib/canvasRenderer";
import { formatMs } from "../lib/timeFormat";
import {
  getExportDimensions,
  type BrandingSettings,
  type ExportSettings,
  type LyricStanza,
  type LyricStyle,
  type OverlayTextItem,
  type PreviewQuality,
  type SelectedElementType,
  type TrackStates,
} from "../types/karaoke";

interface PreviewStageProps {
  hasAudio: boolean;
  isLoadingAudio: boolean;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  waveformPeaks?: Float32Array | null;
  stanzas: LyricStanza[];
  style: LyricStyle;
  onStyleChange: (patch: Partial<LyricStyle>) => void;
  branding: BrandingSettings;
  overlays: OverlayTextItem[];
  onUpdateOverlay: (id: string, patch: Partial<OverlayTextItem>) => void;
  trackStates: TrackStates;
  selectedElement: SelectedElementType;
  selectedOverlayId: string | null;
  onSelectElement: (el: SelectedElementType) => void;
  onSelectOverlay: (id: string | null) => void;
  exportSettings: ExportSettings;
  previewQuality: PreviewQuality;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  songTitle: string;
  songArtist: string;
  backdropImage: HTMLImageElement | null;
  backdropVideo: HTMLVideoElement | null;
  logoImage: HTMLImageElement | null;
  getSpectrumData: () => {
    data: Uint8Array | null;
    levelL: number;
    levelR: number;
    energy: number;
  };
  onTogglePlay: () => void;
  onSeekMs: (ms: number) => void;
  onUploadAudioClick: () => void;
  onLoadDemo: () => void;
  isTapSyncActive: boolean;
  onToggleTapSync: () => void;
  onTapStamp: () => void;
  tapNextLineText: string | null;
  stageContainerRef: React.RefObject<HTMLDivElement | null>;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export function PreviewStage({
  hasAudio,
  isLoadingAudio,
  isPlaying,
  currentTimeMs,
  durationMs,
  waveformPeaks,
  stanzas,
  style,
  onStyleChange,
  branding,
  overlays,
  onUpdateOverlay,
  trackStates,
  selectedElement,
  selectedOverlayId,
  onSelectElement,
  onSelectOverlay,
  exportSettings,
  previewQuality,
  playbackRate,
  onPlaybackRateChange,
  songTitle,
  songArtist,
  backdropImage,
  backdropVideo,
  logoImage,
  getSpectrumData,
  onTogglePlay,
  onSeekMs,
  onUploadAudioClick,
  onLoadDemo,
  isTapSyncActive,
  onToggleTapSync,
  onTapStamp,
  tapNextLineText,
  stageContainerRef,
  isFullscreen,
  onToggleFullscreen,
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBoundsRef = useRef<RenderedElementBounds>({ overlays: {} });
  const meterLRef = useRef<HTMLDivElement | null>(null);
  const meterRRef = useRef<HTMLDivElement | null>(null);
  const waveWrapRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isScrubbingWaveRef = useRef(false);

  const [zoom, setZoom] = useState(1);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);
  const [waveWidth, setWaveWidth] = useState(640);

  const sectionInfo = useMemo(
    () => getActiveSongSection(stanzas, currentTimeMs, durationMs, style, branding),
    [stanzas, currentTimeMs, durationMs, style, branding]
  );

  // Measure waveform container responsively
  useEffect(() => {
    const el = waveWrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 80) setWaveWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Draw real audio waveform showing ups and downs + played progress + section bands
  useEffect(() => {
    const c = waveCanvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const height = 42;
    c.width = Math.max(100, Math.round(waveWidth * dpr));
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, waveWidth, height);

    ctx.fillStyle = "#10131B";
    ctx.fillRect(0, 0, waveWidth, height);

    const safeDur = Math.max(1, durationMs || 1);
    const playX = hasAudio ? Math.max(0, Math.min(waveWidth, (currentTimeMs / safeDur) * waveWidth)) : 0;

    // Draw subtle stanza / interlude colored bands along the bottom
    if (durationMs > 0 && sectionInfo.sections.length > 0) {
      for (const sec of sectionInfo.sections) {
        const sx = (sec.startMs / safeDur) * waveWidth;
        const ex = (sec.endMs / safeDur) * waveWidth;
        const sw = Math.max(2, ex - sx);
        const isCurrent =
          currentTimeMs >= sec.startMs && currentTimeMs <= sec.endMs;
        ctx.fillStyle = sec.accentColor;
        ctx.globalAlpha = isCurrent ? 0.16 : 0.05;
        ctx.fillRect(sx, 0, sw, height - 3);
        ctx.globalAlpha = isCurrent ? 0.95 : 0.45;
        ctx.fillRect(sx, height - 3, sw, 3);
      }
      ctx.globalAlpha = 1;
    }

    // Center axis hairline
    const midY = (height - 3) / 2;
    ctx.fillStyle = "#222632";
    ctx.fillRect(0, midY, waveWidth, 1);

    // Real waveform bars showing dynamic ups & downs
    const barGap = 2.5;
    const barW = 1.6;
    const count = Math.max(20, Math.floor(waveWidth / barGap));
    if (waveformPeaks && waveformPeaks.length > 0) {
      const n = waveformPeaks.length;
      for (let i = 0; i < count; i++) {
        const startIdx = Math.floor((i / count) * n);
        const endIdx = Math.max(startIdx + 1, Math.floor(((i + 1) / count) * n));
        let peak = 0;
        for (let j = startIdx; j < endIdx && j < n; j++) {
          if (waveformPeaks[j] > peak) peak = waveformPeaks[j];
        }
        // Subtle contrast curve keeps quiet vs loud sections unmistakable
        const amp = Math.pow(peak, 0.85);
        const barH = Math.max(1.5, amp * (midY - 3) * 1.9);
        const x = i * barGap;
        const isPlayed = x <= playX;
        ctx.fillStyle = isPlayed ? "#34D399" : "#475569";
        ctx.globalAlpha = isPlayed ? 0.95 : 0.55;
        ctx.fillRect(x, midY - barH / 2, barW, barH);
      }
      ctx.globalAlpha = 1;
    } else if (hasAudio) {
      ctx.fillStyle = "#34D399";
      ctx.globalAlpha = 0.7;
      ctx.fillRect(0, midY - 1, playX, 2);
      ctx.globalAlpha = 1;
    }

    // Playhead indicator
    if (hasAudio) {
      ctx.fillStyle = "#FB7185";
      ctx.fillRect(Math.max(0, Math.min(waveWidth - 1.5, playX - 0.75)), 0, 1.5, height);
    }
  }, [waveformPeaks, waveWidth, currentTimeMs, durationMs, hasAudio, sectionInfo.sections]);

  const seekFromWavePointer = (clientX: number) => {
    const el = waveWrapRef.current;
    if (!el || !hasAudio || durationMs <= 0) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeekMs(pct * durationMs);
  };

  const dragRef = useRef<{
    target: "lyrics" | "overlay";
    overlayId?: string;
    startX: number;
    startY: number;
    initHX: number;
    initVY: number;
  } | null>(null);

  const dims = useMemo(() => getExportDimensions(exportSettings), [exportSettings]);
  const renderDims = useMemo(() => {
    const scaleFactor = previewQuality === "draft" ? 0.5 : Math.min(1, 1280 / Math.max(dims.width, dims.height));
    return {
      width: Math.max(320, Math.round(dims.width * scaleFactor)),
      height: Math.max(320, Math.round(dims.height * scaleFactor)),
    };
  }, [dims, previewQuality]);

  const propsRef = useRef({
    currentTimeMs,
    durationMs,
    stanzas,
    style,
    branding,
    overlays,
    trackStates,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    logoImage,
    getSpectrumData,
    selectedElement,
    selectedOverlayId,
    snapX,
    snapY,
    renderDims,
  });

  propsRef.current = {
    currentTimeMs,
    durationMs,
    stanzas,
    style,
    branding,
    overlays,
    trackStates,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    logoImage,
    getSpectrumData,
    selectedElement,
    selectedOverlayId,
    snapX,
    snapY,
    renderDims,
  };

  useEffect(() => {
    let rafId = 0;
    const draw = () => {
      const canvas = canvasRef.current;
      const p = propsRef.current;
      if (canvas) {
        if (canvas.width !== p.renderDims.width || canvas.height !== p.renderDims.height) {
          canvas.width = p.renderDims.width;
          canvas.height = p.renderDims.height;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const spec = p.getSpectrumData();
          if (meterLRef.current) meterLRef.current.style.width = `${Math.round(spec.levelL * 100)}%`;
          if (meterRRef.current) meterRRef.current.style.width = `${Math.round(spec.levelR * 100)}%`;

          lastBoundsRef.current = renderKaraokeFrame(ctx, canvas.width, canvas.height, {
            timeMs: p.currentTimeMs,
            durationMs: p.durationMs,
            stanzas: p.stanzas,
            style: p.style,
            songTitle: p.songTitle,
            songArtist: p.songArtist,
            backdropImage: p.backdropImage,
            backdropVideo: p.backdropVideo,
            logoImage: p.logoImage,
            branding: p.branding,
            overlays: p.overlays,
            trackStates: p.trackStates,
            spectrumData: spec.data,
            audioEnergy: spec.energy,
            drawSafeGuides: p.style.showSafeZoneGuides,
            selectedElement: p.selectedElement,
            selectedOverlayId: p.selectedOverlayId,
            showCenterSnapX: p.snapX,
            showCenterSnapY: p.snapY,
          });
        }
      }
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const toCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, rectW: 1, rectH: 1 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
      rectW: rect.width,
      rectH: rect.height,
    };
  };

  const hitBox = (x: number, y: number, b?: { x: number; y: number; w: number; h: number }) =>
    Boolean(b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toCanvasCoords(e);
    const bounds = lastBoundsRef.current;

    // Check overlays first
    for (const ov of overlays) {
      if (hitBox(x, y, bounds.overlays[ov.id])) {
        if (trackStates.overlay.locked) return;
        onSelectOverlay(ov.id);
        onSelectElement("overlay");
        dragRef.current = {
          target: "overlay",
          overlayId: ov.id,
          startX: e.clientX,
          startY: e.clientY,
          initHX: ov.xPercent,
          initVY: ov.yPercent,
        };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        return;
      }
    }

    if (hitBox(x, y, bounds.watermark)) {
      onSelectElement("watermark");
      return;
    }

    if (hitBox(x, y, bounds.lyrics) && !trackStates.lyrics.locked) {
      onSelectElement("lyrics");
      dragRef.current = {
        target: "lyrics",
        startX: e.clientX,
        startY: e.clientY,
        initHX: style.horizontalOffset,
        initVY: style.verticalOffset,
      };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }

    onSelectElement("background");
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    const canvas = canvasRef.current;
    if (!d || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dxPct = ((e.clientX - d.startX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - d.startY) / Math.max(1, rect.height)) * 100;

    if (d.target === "lyrics") {
      let nextH = Math.max(-35, Math.min(35, Math.round(d.initHX + dxPct)));
      let nextV = Math.max(-35, Math.min(35, Math.round(d.initVY + dyPct)));
      const snappedX = Math.abs(nextH) <= 2;
      const snappedY = Math.abs(nextV) <= 2;
      if (snappedX) nextH = 0;
      if (snappedY) nextV = 0;
      setSnapX(snappedX);
      setSnapY(snappedY);
      onStyleChange({ horizontalOffset: nextH, verticalOffset: nextV });
    } else if (d.target === "overlay" && d.overlayId) {
      let nextX = Math.max(5, Math.min(95, d.initHX + dxPct));
      let nextY = Math.max(5, Math.min(95, d.initVY + dyPct));
      const snappedX = Math.abs(nextX - 50) <= 2;
      const snappedY = Math.abs(nextY - 50) <= 2;
      if (snappedX) nextX = 50;
      if (snappedY) nextY = 50;
      setSnapX(snappedX);
      setSnapY(snappedY);
      onUpdateOverlay(d.overlayId, { xPercent: Math.round(nextX), yPercent: Math.round(nextY) });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    setSnapX(false);
    setSnapY(false);
  };

  return (
    <section
      ref={stageContainerRef}
      className={
        isFullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-[#0D0F15] overflow-hidden select-none"
          : "flex-1 min-h-0 flex flex-col bg-[#0D0F15] overflow-hidden select-none"
      }
    >
      {/* Top Preview Mini-Controls */}
      <div className="h-8 shrink-0 px-3 border-b border-[#303442]/70 bg-[#141720] flex items-center justify-between text-[10px]">
        <div className="flex items-center gap-2 font-mono text-[#A1A1AA]">
          <span className="text-[#F8FAFC]">{dims.aspect}</span>
          <span>·</span>
          <span>{dims.tag}</span>
          <span>·</span>
          <span>{exportSettings.fps} fps</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Toggle social safe-area guides"
            onClick={() => onStyleChange({ showSafeZoneGuides: !style.showSafeZoneGuides })}
            className={`h-6 px-2 rounded flex items-center gap-1 cursor-pointer transition-colors ${
              style.showSafeZoneGuides
                ? "bg-[#8B5CF6]/20 text-[#A78BFA] border border-[#8B5CF6]/40"
                : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] border border-transparent"
            }`}
          >
            <Shield className="w-3 h-3" />
            <span>Safe Area</span>
          </button>

          <div className="flex items-center bg-[#222632] border border-[#303442] rounded ml-1">
            <button
              type="button"
              title="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
              className="w-6 h-5 flex items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="Fit to view"
              onClick={() => setZoom(1)}
              className="px-1.5 h-5 font-mono text-[#F8FAFC] hover:text-[#A78BFA] cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              title="Zoom in"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
              className="w-6 h-5 flex items-center justify-center text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
          <button
            type="button"
            title={isFullscreen ? "Exit full-screen preview (Esc / F)" : "Full-screen preview (F)"}
            onClick={onToggleFullscreen}
            className={`h-6 px-2 rounded flex items-center gap-1 cursor-pointer transition-colors ${
              isFullscreen
                ? "bg-[#8B5CF6]/20 text-[#A78BFA] border border-[#8B5CF6]/40"
                : "text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-[#222632] border border-transparent"
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            <span>{isFullscreen ? "Exit" : "Full Screen"}</span>
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto relative">
        <div
          className="relative flex items-center justify-center transition-transform duration-150"
          style={{
            transform: `scale(${isFullscreen ? 1 : zoom})`,
            maxWidth: "100%",
            maxHeight: "100%",
            aspectRatio: `${dims.width} / ${dims.height}`,
            height: dims.height > dims.width ? "100%" : undefined,
            width: dims.width >= dims.height ? "100%" : undefined,
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-full object-contain rounded border border-[#303442] bg-[#0D0F15] shadow-2xl cursor-grab active:cursor-grabbing"
          />

          {!hasAudio && !isLoadingAudio && (
            <div className="absolute inset-0 bg-[#0D0F15]/80 rounded flex flex-col items-center justify-center p-4 text-center">
              <p className="text-sm font-semibold text-[#F8FAFC]">No audio track loaded</p>
              <p className="text-xs text-[#A1A1AA] mt-1 mb-4 max-w-xs">
                Upload an MP3/WAV track to remove vocals and synchronize lyrics, or explore the stereo demo.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onUploadAudioClick}
                  className="h-8 px-3.5 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload MP3
                </button>
                <button
                  type="button"
                  onClick={onLoadDemo}
                  className="h-8 px-3.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-xs font-medium text-[#34D399] flex items-center gap-1.5 cursor-pointer"
                >
                  <Music className="w-3.5 h-3.5" />
                  Demo Song
                </button>
              </div>
            </div>
          )}

          {isLoadingAudio && (
            <div className="absolute inset-0 bg-[#0D0F15]/80 rounded flex items-center justify-center gap-2 text-xs text-[#F8FAFC]">
              <Loader2 className="w-4 h-4 animate-spin text-[#A78BFA]" />
              Decoding audio track...
            </div>
          )}
        </div>
      </div>

      {/* Tap-to-Sync Live Banner */}
      {isTapSyncActive && (
        <div className="shrink-0 px-3 py-1.5 bg-[#8B5CF6]/15 border-t border-[#8B5CF6]/40 flex items-center justify-between gap-2 text-xs">
          <div className="truncate text-[#F8FAFC]">
            <span className="text-[#A78BFA] font-semibold mr-2">Next line:</span>
            {tapNextLineText || "Finished"}
          </div>
          <button
            type="button"
            onClick={onTapStamp}
            className="shrink-0 h-6 px-3 rounded bg-[#8B5CF6] text-white text-[11px] font-semibold cursor-pointer"
          >
            Stamp Now (S)
          </button>
        </div>
      )}

      {/* Section Progress & Interactive Audio Waveform */}
      {hasAudio && (
        <div className="shrink-0 bg-[#141720] border-t border-[#303442] px-3 pt-1.5 pb-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: sectionInfo.accentColor }}
              />
              <span className="font-semibold text-[#F8FAFC] truncate">
                {sectionInfo.kind === "stanza"
                  ? `${sectionInfo.label} (${sectionInfo.index}/${sectionInfo.total})`
                  : sectionInfo.label}
              </span>
              {sectionInfo.roleLabel && (
                <span
                  className="font-medium shrink-0"
                  style={{ color: sectionInfo.accentColor }}
                >
                  {sectionInfo.roleLabel}
                </span>
              )}
              {sectionInfo.kind === "stanza" && sectionInfo.lineTotal > 0 && (
                <span className="hidden sm:inline text-[#A1A1AA] font-mono shrink-0">
                  Line {sectionInfo.lineIndex}/{sectionInfo.lineTotal}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0 font-mono text-[9px] text-[#A1A1AA]">
              <div className="w-20 h-1.5 rounded-full bg-[#222632] overflow-hidden" title="Current section progress">
                <div
                  className="h-full transition-[width] duration-100"
                  style={{
                    width: `${Math.round(sectionInfo.progress * 100)}%`,
                    backgroundColor: sectionInfo.accentColor,
                  }}
                />
              </div>
              <span className="tabular-nums text-[#F8FAFC]">
                {Math.round(sectionInfo.progress * 100)}%
              </span>
              <span className="hidden md:inline text-[#303442]">|</span>
              <span className="hidden md:inline tabular-nums">
                Song {Math.round(sectionInfo.overallProgress * 100)}%
              </span>
            </div>
          </div>

          <div
            ref={waveWrapRef}
            title="Click or drag along waveform to seek"
            onPointerDown={(e) => {
              isScrubbingWaveRef.current = true;
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
              seekFromWavePointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!isScrubbingWaveRef.current) return;
              seekFromWavePointer(e.clientX);
            }}
            onPointerUp={() => {
              isScrubbingWaveRef.current = false;
            }}
            onPointerCancel={() => {
              isScrubbingWaveRef.current = false;
            }}
            className="w-full h-[42px] rounded overflow-hidden border border-[#303442]/80 cursor-pointer relative"
          >
            <canvas ref={waveCanvasRef} className="w-full h-full block" />
          </div>
        </div>
      )}

      {/* Transport Bar */}
      <div className="h-11 shrink-0 px-3 bg-[#191C25] border-t border-[#303442] flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => onSeekMs(0)}
            title="Go to start of song (Home)"
            aria-label="Go to start of song"
            className="h-7 px-2 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center gap-1 text-[10px] font-medium disabled:opacity-35 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Start</span>
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => onSeekMs(currentTimeMs - 2000)}
            title="Back 2s"
            aria-label="Back 2 seconds"
            className="w-7 h-7 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <Rewind className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
            aria-label={isPlaying ? "Pause" : "Play"}
            className="w-8 h-8 rounded-full bg-[#8B5CF6] hover:bg-[#7C3AED] text-white flex items-center justify-center disabled:opacity-40 cursor-pointer transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => onSeekMs(currentTimeMs + 2000)}
            title="Forward 2s"
            aria-label="Forward 2 seconds"
            className="w-7 h-7 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <FastForward className="w-3.5 h-3.5" />
          </button>

          <div className="ml-1 font-mono text-xs tabular-nums flex items-center gap-1">
            <span className="text-[#FB7185] font-semibold">{formatMs(currentTimeMs)}</span>
            <span className="text-[#303442]">/</span>
            <span className="text-[#A1A1AA]">{formatMs(durationMs)}</span>
          </div>
        </div>

        {/* Center/Right: Stereo Meter, Speed, Tap-to-Sync */}
        <div className="flex items-center gap-2.5">
          <div className="hidden md:flex flex-col gap-0.5 w-20" title="Stereo output level">
            <div className="h-1 rounded-full bg-[#0D0F15] overflow-hidden">
              <div ref={meterLRef} className="h-full bg-[#34D399] w-0 transition-[width] duration-75" />
            </div>
            <div className="h-1 rounded-full bg-[#0D0F15] overflow-hidden">
              <div ref={meterRRef} className="h-full bg-[#34D399] w-0 transition-[width] duration-75" />
            </div>
          </div>

          <select
            aria-label="Playback speed"
            value={playbackRate}
            onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
            className="h-6 px-1.5 rounded bg-[#222632] border border-[#303442] text-[10px] font-mono text-[#F8FAFC] cursor-pointer"
          >
            <option value={0.5}>0.5×</option>
            <option value={0.75}>0.75×</option>
            <option value={1}>1.0×</option>
            <option value={1.25}>1.25×</option>
            <option value={1.5}>1.5×</option>
          </select>

          <button
            type="button"
            disabled={!hasAudio || stanzas.length === 0}
            onClick={onToggleTapSync}
            className={`h-6 px-2.5 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-35 ${
              isTapSyncActive
                ? "bg-[#FB7185]/20 border-[#FB7185] text-[#FB7185]"
                : "bg-[#222632] border-[#303442] text-[#F8FAFC] hover:border-[#8B5CF6]"
            }`}
          >
            <Crosshair className="w-3 h-3" />
            {isTapSyncActive ? "Stop Sync" : "Tap-to-Sync"}
          </button>
        </div>
      </div>
    </section>
  );
}
