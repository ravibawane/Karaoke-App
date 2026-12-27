import { useEffect, useMemo, useRef, useState } from "react";
import {
  Crosshair,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Shield,
  SkipBack,
  SkipForward,
  Upload,
  ZoomIn,
  ZoomOut,
  Music,
} from "lucide-react";
import { renderKaraokeFrame, type RenderedElementBounds } from "../lib/canvasRenderer";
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
}

export function PreviewStage({
  hasAudio,
  isLoadingAudio,
  isPlaying,
  currentTimeMs,
  durationMs,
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
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastBoundsRef = useRef<RenderedElementBounds>({ overlays: {} });
  const meterLRef = useRef<HTMLDivElement | null>(null);
  const meterRRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);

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
      className="flex-1 min-h-0 flex flex-col bg-[#0D0F15] overflow-hidden select-none"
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
            title="Full-screen preview"
            onClick={() => stageContainerRef.current?.requestFullscreen?.().catch(() => {})}
            className="w-6 h-6 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-auto relative">
        <div
          className="relative flex items-center justify-center transition-transform duration-150"
          style={{
            transform: `scale(${zoom})`,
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

      {/* Transport Bar */}
      <div className="h-11 shrink-0 px-3 bg-[#191C25] border-t border-[#303442] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => onSeekMs(currentTimeMs - 2000)}
            title="Back 2s"
            className="w-7 h-7 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
            className="w-8 h-8 rounded-full bg-[#8B5CF6] hover:bg-[#7C3AED] text-white flex items-center justify-center disabled:opacity-40 cursor-pointer transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={() => onSeekMs(currentTimeMs + 2000)}
            title="Forward 2s"
            className="w-7 h-7 rounded hover:bg-[#222632] text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center justify-center disabled:opacity-35 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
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
