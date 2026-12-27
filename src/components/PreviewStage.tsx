import { useEffect, useRef } from "react";
import {
  Disc3,
  Monitor,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Sun,
  Target,
  Upload,
} from "lucide-react";
import { renderKaraokeFrame } from "../lib/canvasRenderer";
import { formatMs } from "../lib/timeFormat";
import {
  RESOLUTION_DIMENSIONS,
  type ExportSettings,
  type LyricStanza,
  type LyricStyle,
  type ResolutionPreset,
} from "../types/karaoke";

interface PreviewStageProps {
  hasAudio: boolean;
  isLoadingAudio: boolean;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  stanzas: LyricStanza[];
  style: LyricStyle;
  exportSettings: ExportSettings;
  songTitle: string;
  songArtist: string;
  backdropImage: HTMLImageElement | null;
  backdropVideo: HTMLVideoElement | null;
  getSpectrumData: () => { data: Uint8Array | null; levelL: number; levelR: number; energy: number };
  onTogglePlay: () => void;
  onSeekMs: (ms: number) => void;
  onUploadAudioClick: () => void;
  onLoadDemo: () => void;
  isTapSyncActive: boolean;
  onToggleTapSync: () => void;
  onTapStamp: () => void;
  tapNextLineText: string | null;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  activeSeparationLabel: string;
  guideVocalPercent: number;
  onSelectFormat: (preset: ResolutionPreset) => void;
}

export function PreviewStage({
  hasAudio,
  isLoadingAudio,
  isPlaying,
  currentTimeMs,
  durationMs,
  stanzas,
  style,
  exportSettings,
  songTitle,
  songArtist,
  backdropImage,
  backdropVideo,
  getSpectrumData,
  onTogglePlay,
  onSeekMs,
  onUploadAudioClick,
  onLoadDemo,
  isTapSyncActive,
  onToggleTapSync,
  onTapStamp,
  tapNextLineText,
  theme,
  onToggleTheme,
  activeSeparationLabel,
  guideVocalPercent,
  onSelectFormat,
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterLRef = useRef<HTMLDivElement | null>(null);
  const meterRRef = useRef<HTMLDivElement | null>(null);
  const timeRef = useRef(currentTimeMs);
  const stateRef = useRef({
    durationMs,
    stanzas,
    style,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    exportSettings,
    isPlaying,
  });

  useEffect(() => {
    timeRef.current = currentTimeMs;
  }, [currentTimeMs]);

  useEffect(() => {
    stateRef.current = {
      durationMs,
      stanzas,
      style,
      songTitle,
      songArtist,
      backdropImage,
      backdropVideo,
      exportSettings,
      isPlaying,
    };
  }, [durationMs, stanzas, style, songTitle, songArtist, backdropImage, backdropVideo, exportSettings, isPlaying]);

  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      const st = stateRef.current;
      if (canvas) {
        const dims = RESOLUTION_DIMENSIONS[st.exportSettings.resolution];
        const targetW =
          dims.aspect === "9:16" ? 540 : dims.aspect === "1:1" ? 900 : 1280;
        const targetH =
          dims.aspect === "9:16" ? 960 : dims.aspect === "1:1" ? 900 : 720;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const { data, levelL, levelR, energy } = getSpectrumData();
          renderKaraokeFrame(ctx, targetW, targetH, {
            timeMs: timeRef.current,
            durationMs: st.durationMs,
            stanzas: st.stanzas,
            style: st.style,
            songTitle: st.songTitle,
            songArtist: st.songArtist,
            backdropImage: st.backdropImage,
            backdropVideo: st.backdropVideo,
            spectrumData: data,
            audioEnergy: energy,
            drawSafeGuides: st.style.showSafeZoneGuides,
          });
          if (meterLRef.current) {
            meterLRef.current.style.transform = `scaleX(${Math.min(1, levelL).toFixed(3)})`;
          }
          if (meterRRef.current) {
            meterRRef.current.style.transform = `scaleX(${Math.min(1, levelR).toFixed(3)})`;
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [getSpectrumData]);

  const dims = RESOLUTION_DIMENSIONS[exportSettings.resolution];
  const isVertical = dims.aspect === "9:16";
  const isSquare = dims.aspect === "1:1";

  const formatCards: Array<{
    preset: ResolutionPreset;
    title: string;
    ratio: string;
    note: string;
    Icon: typeof Monitor;
  }> = [
    {
      preset: "1080p",
      title: "YouTube",
      ratio: "16:9",
      note: "1920×1080 widescreen",
      Icon: Monitor,
    },
    {
      preset: "shorts",
      title: "Instagram Reels",
      ratio: "9:16",
      note: "Safe-zone auto-fit",
      Icon: Smartphone,
    },
    {
      preset: "instagram_post",
      title: "Instagram Post",
      ratio: "1:1",
      note: "1080×1080 square",
      Icon: Square,
    },
  ];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-zinc-100/80 dark:bg-[#09090B] transition-colors">
      {/* Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4 lg:p-5 overflow-hidden">
        <div
          className={`relative rounded-xl overflow-hidden border border-zinc-300/80 dark:border-zinc-800 shadow-lg bg-[#09090B] ${
            isVertical
              ? "h-full max-h-full aspect-[9/16]"
              : isSquare
              ? "h-full max-h-full aspect-square"
              : "w-full max-w-[960px] max-h-full aspect-[16/9]"
          }`}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block object-contain"
          />

          {/* Clean initial format chooser + upload action overlay */}
          {!hasAudio && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/70 backdrop-blur-[3px] p-5 text-center overflow-y-auto">
              <h1
                className={`font-display font-bold tracking-tight text-white [text-wrap:balance] ${
                  isVertical ? "text-xl max-w-[220px]" : "text-2xl sm:text-3xl max-w-md"
                }`}
              >
                Choose your video format
              </h1>
              <p
                className={`mt-1.5 text-zinc-300 leading-relaxed ${
                  isVertical ? "text-[11px] max-w-[220px]" : "text-xs sm:text-sm max-w-md"
                }`}
              >
                Instagram modes keep every stanza inside the visible safe area automatically.
              </p>

              {/* Format picker cards */}
              <div
                className={`mt-4 w-full grid gap-2 ${
                  isVertical ? "grid-cols-1 max-w-[215px]" : "grid-cols-3 max-w-[490px]"
                }`}
              >
                {formatCards.map(({ preset, title, ratio, note, Icon }) => {
                  const selected =
                    preset === "1080p"
                      ? dims.platform === "YouTube"
                      : exportSettings.resolution === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onSelectFormat(preset)}
                      className={`rounded-lg border px-2.5 py-2.5 text-left transition-all cursor-pointer ${
                        selected
                          ? "border-amber-500 bg-amber-500/20 text-white"
                          : "border-zinc-700 bg-zinc-900/75 text-zinc-200 hover:border-zinc-500"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <Icon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            selected ? "text-amber-400" : "text-zinc-400"
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-[10px] text-zinc-400">{ratio}</span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold leading-tight truncate">
                        {title}
                      </p>
                      <p className="mt-0.5 text-[10px] text-zinc-400 truncate">{note}</p>
                    </button>
                  );
                })}
              </div>

              <div
                className={`mt-5 flex flex-wrap items-center justify-center gap-2.5 ${
                  isVertical ? "flex-col w-full max-w-[215px]" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={onUploadAudioClick}
                  disabled={isLoadingAudio}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-zinc-950 text-xs sm:text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                    isVertical ? "w-full" : ""
                  }`}
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  {isLoadingAudio ? "Loading..." : "Upload Audio Track"}
                </button>
                <button
                  type="button"
                  onClick={onLoadDemo}
                  disabled={isLoadingAudio}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-zinc-600 bg-zinc-900/80 text-zinc-100 text-xs sm:text-sm font-medium hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 ${
                    isVertical ? "w-full" : ""
                  }`}
                >
                  <Disc3 className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  Try Demo Track
                </button>
              </div>
            </div>
          )}

          {/* Tap-to-Sync prompt bar while live stamping */}
          {hasAudio && isTapSyncActive && (
            <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-3 px-4 py-2 rounded-lg bg-zinc-950/85 border border-amber-500/50 text-zinc-100">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-amber-400">
                  Tap-to-Sync active — press S or click Stamp when sung
                </p>
                <p className="text-sm font-medium truncate">
                  {tapNextLineText || "All lines stamped — exit to fine-tune on timeline"}
                </p>
              </div>
              <button
                type="button"
                onClick={onTapStamp}
                disabled={!tapNextLineText}
                className="px-3.5 py-1.5 rounded-md bg-amber-500 text-zinc-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40"
              >
                Stamp (S)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Workspace Toolbar */}
      <div className="shrink-0 h-14 px-4 lg:px-5 border-t border-zinc-200 dark:border-zinc-800/90 bg-white dark:bg-[#0E0E11] flex items-center justify-between gap-4 transition-colors">
        {/* Left: Playback controls & exact millisecond timecode */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSeekMs(0)}
            disabled={!hasAudio}
            aria-label="Jump to start"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSeekMs(Math.max(0, currentTimeMs - 2000))}
            disabled={!hasAudio}
            aria-label="Back 2 seconds"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!hasAudio}
            aria-label={isPlaying ? "Pause" : "Play"}
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-amber-400 transition-colors cursor-pointer disabled:opacity-40"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => onSeekMs(Math.min(durationMs, currentTimeMs + 2000))}
            disabled={!hasAudio}
            aria-label="Forward 2 seconds"
            className="p-2 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-40"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <div className="ml-2 pl-3 border-l border-zinc-200 dark:border-zinc-800 font-mono text-xs tabular-nums flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-zinc-900 dark:text-zinc-100 font-medium">
              {formatMs(currentTimeMs)}
            </span>
            <span className="text-zinc-400 dark:text-zinc-600">/</span>
            <span className="text-zinc-500 dark:text-zinc-400">
              {formatMs(durationMs)}
            </span>
          </div>
        </div>

        {/* Center: Unboxed context metadata + singer legend + live stereo output meter */}
        <div className="hidden xl:flex items-center gap-5 min-w-0">
          {stanzas.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
              {(["male", "female", "duet"] as const).map((role) => (
                <span key={role} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-2 h-2 rounded-[2px]"
                    style={{ backgroundColor: style.singerPresets[role].activeColor }}
                  />
                  {style.singerPresets[role].label}
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 truncate">
            <span className="whitespace-nowrap">{dims.tag}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{activeSeparationLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums whitespace-nowrap">Guide {guideVocalPercent}%</span>
          </div>

          <div className="flex flex-col gap-1 w-24 shrink-0" aria-label="Stereo output level">
            <div className="h-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <div
                ref={meterLRef}
                className="h-full w-full origin-left bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-transform duration-75"
                style={{ transform: "scaleX(0)" }}
              />
            </div>
            <div className="h-1 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
              <div
                ref={meterRRef}
                className="h-full w-full origin-left bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-transform duration-75"
                style={{ transform: "scaleX(0)" }}
              />
            </div>
          </div>
        </div>

        {/* Right: Tap-to-Sync toggle & Dark/Light mode switch */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleTapSync}
            disabled={!hasAudio || stanzas.length === 0}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
              isTapSyncActive
                ? "bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/50"
                : "text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            }`}
          >
            <Target className="w-3.5 h-3.5" aria-hidden="true" />
            {isTapSyncActive ? "Done Syncing" : "Tap to Sync"}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            className="p-2 rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
