import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  FastForward,
  Pause,
  Play,
  Redo2,
  Repeat,
  Rewind,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { resolveLineStyle } from "../lib/canvasRenderer";
import {
  flattenLines,
  formatMs,
  formatRulerMs,
  getLineSyncStatus,
  parseTimecode,
  validateLyricTimings,
} from "../lib/timeFormat";
import {
  PLAYBACK_SPEED_OPTIONS,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
  type ManualSyncGranularity,
  type SingerRole,
  type SyncMode,
  type SyncStatus,
} from "../types/karaoke";

interface ManualSyncWorkspaceProps {
  hasAudio: boolean;
  isPlaying: boolean;
  durationMs: number;
  currentTimeMs: number;
  waveformPeaks: Float32Array | null;
  stanzas: LyricStanza[];
  syncMode: SyncMode;
  onSyncModeChange: (mode: SyncMode) => void;
  granularity: ManualSyncGranularity;
  onGranularityChange: (g: ManualSyncGranularity) => void;
  selectedLineId: string | null;
  onSelectLine: (id: string) => void;
  selectedWordIndex: number;
  onSelectWordIndex: (idx: number) => void;
  playbackRate: number;
  onPlaybackRateChange: (rate: number) => void;
  isReviewing: boolean;
  onToggleReviewSync: () => void;
  autoAdvance: boolean;
  onAutoAdvanceChange: (v: boolean) => void;
  pauseAfterStamp: boolean;
  onPauseAfterStampChange: (v: boolean) => void;
  preserveManualOnAi: boolean;
  onPreserveManualOnAiChange: (v: boolean) => void;
  loopEnabled: boolean;
  loopStartMs: number;
  loopEndMs: number;
  onSetLoopStart: (ms: number) => void;
  onSetLoopEnd: (ms: number) => void;
  onToggleLoop: () => void;
  onClearLoop: () => void;
  onLoopSelectedLine: () => void;
  onTogglePlay: () => void;
  onSeekMs: (ms: number) => void;
  onStampCurrent: () => void;
  onEndCurrentLine?: () => void;
  onStepBackRetap?: () => void;
  onUpdateLineText: (lineId: string, text: string) => void;
  onUpdateLineTiming: (lineId: string, startMs: number, endMs: number, status?: SyncStatus) => void;
  onUpdateWordTiming: (lineId: string, wordIdx: number, startMs: number, endMs: number) => void;
  style?: LyricStyle;
  onUpdateLineStyle?: (
    lineId: string,
    patch: Partial<Pick<LyricLine, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
  ) => void;
  onNudgeSelected: (deltaMs: number) => void;
  onSetStartToPlayhead: () => void;
  onSetEndToPlayhead: () => void;
  onClearSelectedTimestamp: () => void;
  onResetLine: (lineId: string) => void;
  onResetAllTimestamps: () => void;
  onDeleteLine: (lineId: string) => void;
  onGlobalOffsetMs: (offsetMs: number) => void;
  onOffsetFromSelectedMs?: (offsetMs: number) => void;
  onRunAiSync: (onlySelected?: boolean) => void;
  isAiSyncing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSaveApply: () => void;
}

const STATUS_BADGE: Record<SyncStatus, { label: string; cls: string; dot: string }> = {
  unsynced: { label: "Not synced", cls: "text-[#A1A1AA] bg-[#222632] border-[#303442]", dot: "bg-[#64748B]" },
  ai: { label: "AI synced", cls: "text-[#A78BFA] bg-[#8B5CF6]/15 border-[#8B5CF6]/40", dot: "bg-[#8B5CF6]" },
  manual: { label: "Manual", cls: "text-[#34D399] bg-[#34D399]/15 border-[#34D399]/40", dot: "bg-[#34D399]" },
  review: { label: "Needs review", cls: "text-amber-300 bg-amber-500/15 border-amber-500/40", dot: "bg-amber-400" },
};

export function ManualSyncWorkspace(props: ManualSyncWorkspaceProps) {
  const {
    hasAudio,
    isPlaying,
    durationMs,
    currentTimeMs,
    waveformPeaks,
    stanzas,
    granularity,
    selectedLineId,
    selectedWordIndex,
    playbackRate,
    isReviewing,
    loopEnabled,
    loopStartMs,
    loopEndMs,
  } = props;

  const [heightPx, setHeightPx] = useState(370);
  const [zoom, setZoom] = useState(2.2);
  const [autoScroll, setAutoScroll] = useState(true);
  const [seekDraft, setSeekDraft] = useState("");
  const [offsetDraft, setOffsetDraft] = useState("200");
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  const waveScrollRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);
  const dragMarkerRef = useRef<{
    kind: "playhead" | "line_start" | "line_end" | "word_start";
    lineId?: string;
    wordIdx?: number;
  } | null>(null);

  const flatLines = useMemo(() => flattenLines(stanzas), [stanzas]);
  const lineStanzaMap = useMemo(() => {
    const map = new Map<string, LyricStanza>();
    for (const s of stanzas) {
      for (const l of s.lines) map.set(l.id, s);
    }
    return map;
  }, [stanzas]);
  const selectedLine = useMemo(
    () => flatLines.find((l) => l.id === selectedLineId) ?? null,
    [flatLines, selectedLineId]
  );
  const validationIssues = useMemo(
    () => validateLyricTimings(stanzas, durationMs),
    [stanzas, durationMs]
  );

  // Sync progress summary
  const stats = useMemo(() => {
    const total = flatLines.length;
    const synced = flatLines.filter((l) => getLineSyncStatus(l) !== "unsynced").length;
    const remaining = Math.max(0, total - synced);
    const pct = total === 0 ? 0 : Math.round((synced / total) * 100);
    return { total, synced, remaining, pct };
  }, [flatLines]);

  const effectiveDuration = Math.max(10000, durationMs || 60000);
  const totalWidth = Math.max(820, Math.round((effectiveDuration / 1000) * 44 * zoom));
  const msToPx = (ms: number) => (Math.max(0, Math.min(effectiveDuration, ms)) / effectiveDuration) * totalWidth;
  const pxToMs = (px: number) => Math.max(0, Math.min(effectiveDuration, Math.round((px / totalWidth) * effectiveDuration)));

  const selectedIndex = useMemo(
    () => flatLines.findIndex((l) => l.id === selectedLineId),
    [flatLines, selectedLineId]
  );
  const nextCueLine =
    selectedIndex >= 0 && selectedIndex + 1 < flatLines.length
      ? flatLines[selectedIndex + 1]
      : null;

  const formatShortTime = (ms: number) => {
    const safe = Math.max(0, ms);
    const totalSec = safe / 1000;
    const mins = Math.floor(totalSec / 60);
    const secs = Math.floor(totalSec % 60);
    const tenths = Math.floor((safe % 1000) / 100);
    return `${mins}:${String(secs).padStart(2, "0")}.${tenths}`;
  };

  // Draw real waveform generated strictly from uploaded AudioBuffer peaks
  // (cap backing canvas width at 12000px so long songs never blank out at high zoom)
  useEffect(() => {
    const c = waveCanvasRef.current;
    if (!c) return;
    const drawWidth = Math.min(totalWidth, 12000);
    c.width = drawWidth;
    c.height = 76;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, drawWidth, c.height);

    ctx.fillStyle = "#0D0F15";
    ctx.fillRect(0, 0, drawWidth, c.height);

    // Center hairline
    ctx.fillStyle = "#1F2430";
    ctx.fillRect(0, c.height / 2, drawWidth, 1);

    if (!waveformPeaks || waveformPeaks.length === 0) return;

    const mid = c.height / 2;
    const step = Math.max(1.5, drawWidth / waveformPeaks.length);
    for (let i = 0; i < waveformPeaks.length; i++) {
      const x = (i / waveformPeaks.length) * drawWidth;
      const amp = Math.max(1.5, waveformPeaks[i] * (c.height * 0.43));
      const ms = (i / waveformPeaks.length) * effectiveDuration;
      const inSelected =
        selectedLine &&
        getLineSyncStatus(selectedLine) !== "unsynced" &&
        ms >= selectedLine.startMs &&
        ms <= selectedLine.endMs;
      ctx.fillStyle = inSelected ? "#A78BFA" : "#34D399";
      ctx.globalAlpha = inSelected ? 0.92 : 0.7;
      ctx.fillRect(x, mid - amp, Math.max(1, step * 0.7), amp * 2);
    }
    ctx.globalAlpha = 1;
  }, [waveformPeaks, totalWidth, selectedLine, effectiveDuration]);

  // Auto-scroll waveform during playback
  useEffect(() => {
    if (!autoScroll || !isPlaying || !waveScrollRef.current) return;
    const el = waveScrollRef.current;
    const px = msToPx(currentTimeMs);
    const left = el.scrollLeft;
    const right = left + el.clientWidth;
    if (px < left + 80 || px > right - 120) {
      el.scrollLeft = Math.max(0, px - el.clientWidth * 0.35);
    }
  }, [currentTimeMs, isPlaying, autoScroll, totalWidth]);

  // Auto-scroll selected lyric row into view
  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedLineId]);

  // Global pointer drag for waveform playhead and lyric/word markers
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragMarkerRef.current;
      const scroller = waveScrollRef.current;
      if (!d || !scroller) return;
      const rect = scroller.getBoundingClientRect();
      const x = e.clientX - rect.left + scroller.scrollLeft;
      const ms = pxToMs(x);
      if (d.kind === "playhead") {
        props.onSeekMs(ms);
      } else if (d.kind === "line_start" && d.lineId) {
        const line = flatLines.find((l) => l.id === d.lineId);
        if (line) {
          props.onUpdateLineTiming(d.lineId, Math.min(ms, line.endMs - 150), line.endMs, "manual");
        }
      } else if (d.kind === "line_end" && d.lineId) {
        const line = flatLines.find((l) => l.id === d.lineId);
        if (line) {
          props.onUpdateLineTiming(d.lineId, line.startMs, Math.max(ms, line.startMs + 150), "manual");
        }
      } else if (d.kind === "word_start" && d.lineId && typeof d.wordIdx === "number") {
        const line = flatLines.find((l) => l.id === d.lineId);
        const w = line?.words[d.wordIdx];
        if (line && w) {
          const clamped = Math.max(line.startMs, Math.min(line.endMs - 40, ms));
          props.onUpdateWordTiming(d.lineId, d.wordIdx, clamped, Math.max(clamped + 40, w.endMs));
        }
      }
    };
    const up = () => {
      dragMarkerRef.current = null;
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  });

  const handleResizePanel = (e: React.PointerEvent) => {
    const startY = e.clientY;
    const startH = heightPx;
    const move = (ev: PointerEvent) => {
      setHeightPx(Math.max(240, Math.min(540, startH + (startY - ev.clientY))));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const handleSeekForm = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTimecode(seekDraft);
    if (parsed !== null) {
      props.onSeekMs(parsed);
      setSeekDraft("");
    }
  };

  const tickStepSec = zoom >= 4 ? 1 : zoom >= 2 ? 2 : zoom >= 1 ? 5 : 10;
  const ticks: number[] = [];
  for (let s = 0; s * 1000 <= effectiveDuration; s += tickStepSec) ticks.push(s * 1000);

  return (
    <section
      style={{ height: heightPx }}
      className="shrink-0 bg-[#191C25] border-t border-[#303442] flex flex-col select-none"
    >
      {/* Vertical Resize Handle */}
      <div
        onPointerDown={handleResizePanel}
        title="Drag to resize Manual Sync workspace"
        className="h-1.5 shrink-0 cursor-ns-resize bg-[#141720] hover:bg-[#8B5CF6]/60 transition-colors"
      />

      {/* Row 1: Mode Switch, Granularity, Progress, Review, Save */}
      <div className="h-9 shrink-0 px-3 border-b border-[#303442] flex items-center justify-between gap-2 text-[11px] overflow-x-auto">
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center p-0.5 rounded bg-[#0D0F15] border border-[#303442]">
            <button
              type="button"
              onClick={() => props.onSyncModeChange("ai")}
              className="h-6 px-2.5 rounded text-[10px] font-semibold text-[#A1A1AA] hover:text-[#F8FAFC] flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              AI Sync Lyrics
            </button>
            <button
              type="button"
              className="h-6 px-2.5 rounded bg-[#8B5CF6] text-white text-[10px] font-semibold cursor-default"
            >
              Manual Sync Lyrics
            </button>
          </div>

          <div className="flex items-center p-0.5 rounded bg-[#222632] border border-[#303442]">
            <button
              type="button"
              onClick={() => props.onGranularityChange("line")}
              className={`h-5 px-2 rounded text-[10px] font-medium cursor-pointer ${
                granularity === "line" ? "bg-[#292D3B] text-[#F8FAFC]" : "text-[#A1A1AA]"
              }`}
            >
              Line-by-Line
            </button>
            <button
              type="button"
              onClick={() => props.onGranularityChange("word")}
              className={`h-5 px-2 rounded text-[10px] font-medium cursor-pointer ${
                granularity === "word" ? "bg-[#292D3B] text-[#A78BFA]" : "text-[#A1A1AA]"
              }`}
            >
              Word-by-Word
            </button>
          </div>

          {/* Sync Progress */}
          <div className="flex items-center gap-2 pl-2 border-l border-[#303442] text-[10px] font-mono">
            <span className="text-[#34D399]">{stats.synced}/{stats.total} synced</span>
            <span className="text-[#A1A1AA]">({stats.remaining} left)</span>
            <div className="w-16 h-1.5 rounded-full bg-[#0D0F15] overflow-hidden">
              <div className="h-full bg-[#34D399]" style={{ width: `${stats.pct}%` }} />
            </div>
            <span className="text-[#F8FAFC]">{stats.pct}%</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!props.canUndo}
            onClick={props.onUndo}
            title="Undo (Ctrl+Z)"
            className="h-6 px-1.5 rounded bg-[#222632] border border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={!props.canRedo}
            onClick={props.onRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="h-6 px-1.5 rounded bg-[#222632] border border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3 h-3" />
          </button>

          <button
            type="button"
            disabled={!hasAudio}
            onClick={props.onToggleReviewSync}
            className={`h-6 px-2.5 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
              isReviewing
                ? "bg-[#34D399]/20 border-[#34D399] text-[#34D399]"
                : "bg-[#222632] border-[#303442] text-[#F8FAFC] hover:border-[#34D399]"
            }`}
          >
            <Eye className="w-3 h-3" />
            {isReviewing ? "Stop Review" : "Review Sync (1×)"}
          </button>

          <button
            type="button"
            onClick={props.onSaveApply}
            className="h-6 px-2.5 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Save className="w-3 h-3" />
            Save & Apply
          </button>
        </div>
      </div>

      {/* Row 2: Audio Navigation, Variable Speed (pitch-preserving), A-B Loop */}
      <div className="h-9 shrink-0 px-3 bg-[#141720] border-b border-[#303442] flex items-center justify-between gap-2 text-[10px] overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Restart audio"
            onClick={() => props.onSeekMs(0)}
            className="w-6 h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] flex items-center justify-center cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Rewind 5s (Shift+←)"
            onClick={() => props.onSeekMs(currentTimeMs - 5000)}
            className="h-6 px-1.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] flex items-center gap-0.5 cursor-pointer"
          >
            <Rewind className="w-3 h-3" /> 5s
          </button>
          <button
            type="button"
            title="Rewind 1s (←)"
            onClick={() => props.onSeekMs(currentTimeMs - 1000)}
            className="h-6 px-1.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] cursor-pointer"
          >
            −1s
          </button>
          <button
            type="button"
            disabled={!hasAudio}
            onClick={props.onTogglePlay}
            title="Play / Pause (Space)"
            className="w-7 h-6 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <button
            type="button"
            title="Forward 1s (→)"
            onClick={() => props.onSeekMs(currentTimeMs + 1000)}
            className="h-6 px-1.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] cursor-pointer"
          >
            +1s
          </button>
          <button
            type="button"
            title="Forward 5s (Shift+→)"
            onClick={() => props.onSeekMs(currentTimeMs + 5000)}
            className="h-6 px-1.5 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] flex items-center gap-0.5 cursor-pointer"
          >
            5s <FastForward className="w-3 h-3" />
          </button>

          <span className="ml-1.5 font-mono text-[#FB7185] font-semibold tabular-nums">
            {formatMs(currentTimeMs)}
          </span>
          <span className="text-[#303442]">/</span>
          <span className="font-mono text-[#A1A1AA] tabular-nums">{formatMs(durationMs)}</span>

          <form onSubmit={handleSeekForm} className="ml-1 flex items-center">
            <input
              value={seekDraft}
              onChange={(e) => setSeekDraft(e.target.value)}
              placeholder="mm:ss.ms"
              title="Type exact timestamp and press Enter to seek"
              className="w-16 h-6 px-1.5 rounded bg-[#222632] border border-[#303442] font-mono text-[10px] text-[#F8FAFC] focus:outline-none focus:border-[#8B5CF6]"
            />
          </form>
        </div>

        {/* Speed Selector (pitch preserved) */}
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[#A1A1AA]">Speed:</span>
          {PLAYBACK_SPEED_OPTIONS.map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => props.onPlaybackRateChange(spd)}
              title="Preview/editing speed only (original timestamps & export stay 1×)"
              className={`h-5 px-1.5 rounded font-mono cursor-pointer border ${
                playbackRate === spd
                  ? "bg-[#8B5CF6]/25 border-[#8B5CF6] text-[#A78BFA] font-semibold"
                  : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
              }`}
            >
              {spd}×
            </button>
          ))}
        </div>

        {/* A–B Loop Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => props.onSetLoopStart(currentTimeMs)}
            title="Mark loop start (A) at playhead"
            className="h-5 px-1.5 rounded bg-[#222632] border border-[#303442] text-[#F8FAFC] hover:border-[#A78BFA] cursor-pointer"
          >
            Set A
          </button>
          <button
            type="button"
            onClick={() => props.onSetLoopEnd(currentTimeMs)}
            title="Mark loop end (B) at playhead"
            className="h-5 px-1.5 rounded bg-[#222632] border border-[#303442] text-[#F8FAFC] hover:border-[#A78BFA] cursor-pointer"
          >
            Set B
          </button>
          <button
            type="button"
            disabled={!selectedLine}
            onClick={props.onLoopSelectedLine}
            title="Loop selected lyric with ±1s padding"
            className="h-5 px-1.5 rounded bg-[#222632] border border-[#303442] text-[#A78BFA] disabled:opacity-40 cursor-pointer"
          >
            Loop Line ±1s
          </button>
          <button
            type="button"
            onClick={props.onToggleLoop}
            disabled={loopEndMs <= loopStartMs + 100}
            title="Toggle A-B loop playback"
            className={`h-5 px-1.5 rounded border flex items-center gap-0.5 cursor-pointer disabled:opacity-40 ${
              loopEnabled
                ? "bg-[#34D399]/20 border-[#34D399] text-[#34D399]"
                : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
            }`}
          >
            <Repeat className="w-2.5 h-2.5" />
            Loop
          </button>
          {loopEnabled && (
            <button
              type="button"
              onClick={props.onClearLoop}
              title="Disable loop (Esc)"
              className="h-5 px-1 rounded bg-[#FB7185]/20 text-[#FB7185] cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Waveform + Scrollable Lyrics List */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Real Interactive Waveform */}
        <div className="h-[100px] shrink-0 border-b border-[#303442] bg-[#0D0F15] flex flex-col">
          <div className="h-5 shrink-0 px-2.5 bg-[#141720] border-b border-[#303442]/70 flex items-center justify-between text-[9px] text-[#A1A1AA]">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#F8FAFC]">Waveform</span>
              {loopEndMs > loopStartMs + 100 && (
                <span className="font-mono text-[#34D399]">
                  A–B: {formatMs(loopStartMs)} → {formatMs(loopEndMs)}
                </span>
              )}
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(e) => setAutoScroll(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
                Auto-scroll
              </label>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(2))))}
                className="w-5 h-4 rounded bg-[#222632] flex items-center justify-center hover:text-[#F8FAFC] cursor-pointer"
              >
                <ZoomOut className="w-2.5 h-2.5" />
              </button>
              <span className="font-mono w-7 text-center">{zoom.toFixed(1)}×</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(8, Number((z + 0.5).toFixed(2))))}
                className="w-5 h-4 rounded bg-[#222632] flex items-center justify-center hover:text-[#F8FAFC] cursor-pointer"
              >
                <ZoomIn className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>

          <div ref={waveScrollRef} className="flex-1 overflow-x-auto overflow-y-hidden relative">
            <div
              style={{ width: totalWidth }}
              className="relative h-full cursor-pointer"
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ms = pxToMs(e.clientX - rect.left);
                props.onSeekMs(ms);
                dragMarkerRef.current = { kind: "playhead" };
              }}
            >
              <canvas ref={waveCanvasRef} className="w-full h-full block" />

              {/* Ruler Ticks */}
              {ticks.map((ms) => (
                <div
                  key={ms}
                  style={{ left: msToPx(ms) }}
                  className="absolute top-0 text-[8px] font-mono text-[#A1A1AA]/80 pl-0.5 pointer-events-none"
                >
                  {formatRulerMs(ms, zoom >= 4)}
                </div>
              ))}

              {/* A–B Loop Highlight */}
              {loopEndMs > loopStartMs + 100 && (
                <div
                  style={{
                    left: msToPx(loopStartMs),
                    width: Math.max(4, msToPx(loopEndMs - loopStartMs)),
                  }}
                  className={`absolute inset-y-0 pointer-events-none border-x ${
                    loopEnabled
                      ? "bg-[#34D399]/12 border-[#34D399]"
                      : "bg-[#A1A1AA]/8 border-[#A1A1AA]/40 border-dashed"
                  }`}
                />
              )}

              {/* Lyric Start Markers (draggable) */}
              {flatLines.map((line) => {
                const st = getLineSyncStatus(line);
                if (st === "unsynced") return null;
                const isSel = line.id === selectedLineId;
                const pStanza = lineStanzaMap.get(line.id);
                const singerCol =
                  pStanza && props.style
                    ? resolveLineStyle(pStanza, line, props.style).activeColor
                    : null;
                return (
                  <div key={line.id}>
                    <div
                      title={`Line start: ${line.text} (${formatMs(line.startMs)})`}
                      style={{
                        left: msToPx(line.startMs),
                        backgroundColor: singerCol || undefined,
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        props.onSelectLine(line.id);
                        dragMarkerRef.current = { kind: "line_start", lineId: line.id };
                      }}
                      className={`absolute top-0 bottom-0 w-1 cursor-ew-resize ${
                        singerCol
                          ? isSel
                            ? "z-10 opacity-100"
                            : "opacity-80"
                          : isSel
                          ? "bg-[#A78BFA] z-10"
                          : st === "manual"
                          ? "bg-[#34D399]/70"
                          : "bg-[#8B5CF6]/60"
                      }`}
                    />
                    {isSel && (
                      <div
                        title={`Line end (${formatMs(line.endMs)})`}
                        style={{ left: msToPx(line.endMs) }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          dragMarkerRef.current = { kind: "line_end", lineId: line.id };
                        }}
                        className="absolute top-0 bottom-0 w-1 bg-[#A78BFA] cursor-ew-resize z-10"
                      />
                    )}
                    {/* Word boundaries in word-by-word mode */}
                    {isSel &&
                      granularity === "word" &&
                      line.words.map((w, wi) => (
                        <div
                          key={`${line.id}_w_${wi}`}
                          title={`Word: ${w.text} (${formatMs(w.startMs)})`}
                          style={{ left: msToPx(w.startMs) }}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            props.onSelectWordIndex(wi);
                            dragMarkerRef.current = { kind: "word_start", lineId: line.id, wordIdx: wi };
                          }}
                          className={`absolute bottom-0 h-5 w-0.5 cursor-ew-resize z-10 ${
                            wi === selectedWordIndex ? "bg-amber-300" : "bg-white/60"
                          }`}
                        />
                      ))}
                  </div>
                );
              })}

              {/* Playhead #FB7185 */}
              <div
                style={{ left: msToPx(currentTimeMs) }}
                className="absolute top-0 bottom-0 w-px bg-[#FB7185] pointer-events-none z-20"
              >
                <div className="w-2 h-2 -ml-[3.5px] bg-[#FB7185] rotate-45" />
              </div>
            </div>
          </div>
        </div>

        {/* Now Cueing Live Tap-to-Sync Strip */}
        {flatLines.length > 0 && selectedLine && (
          <div className="h-9 shrink-0 px-3 bg-[#171B26] border-b border-[#303442] flex items-center justify-between gap-2 text-[11px]">
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#34D399]/15 text-[#34D399] border border-[#34D399]/40 shrink-0">
                Line {Math.max(1, selectedIndex + 1)}
              </span>
              <span className="truncate font-semibold text-[#F8FAFC]">{selectedLine.text}</span>
              {nextCueLine && (
                <span className="hidden xl:inline truncate text-[10px] text-[#71717A] max-w-[220px]">
                  Next: {nextCueLine.text}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0 text-[10px]">
              {props.onStepBackRetap && (
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={props.onStepBackRetap}
                  title="Jump back to previous line & rewind 1.5s to re-tap (Z)"
                  className="h-6 px-2 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  ↺ Re-tap (Z)
                </button>
              )}
              {props.onEndCurrentLine && (
                <button
                  type="button"
                  disabled={!hasAudio}
                  onClick={props.onEndCurrentLine}
                  title="Mark where singing stops before an instrumental break (E)"
                  className="h-6 px-2 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-medium disabled:opacity-40 cursor-pointer"
                >
                  End / Break (E)
                </button>
              )}
              <button
                type="button"
                disabled={!hasAudio}
                onClick={props.onStampCurrent}
                title="Stamp start time of current line at playhead and advance (Enter)"
                className="h-6 px-2.5 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] text-white font-semibold disabled:opacity-40 flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                Stamp {formatShortTime(currentTimeMs)} (Enter)
              </button>
            </div>
          </div>
        )}

        {/* Lower Split: Lyrics Rows + Precision Timing Bar */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Scrollable Lyric Sync Rows */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#303442]/60">
            {flatLines.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#A1A1AA]">
                Paste or import lyrics in the left Lyrics panel first, then synchronize line-by-line or word-by-word here.
              </div>
            ) : (
              flatLines.map((line, idx) => {
                const isSel = line.id === selectedLineId;
                const status = getLineSyncStatus(line);
                const badge = STATUS_BADGE[status];
                const issues = validationIssues.get(line.id);
                const durMs = Math.max(0, line.endMs - line.startMs);
                const parentStanza = lineStanzaMap.get(line.id);
                const resolvedSinger =
                  parentStanza && props.style
                    ? resolveLineStyle(parentStanza, line, props.style)
                    : null;
                const effectiveRole: SingerRole =
                  line.singerRole ?? parentStanza?.singerRole ?? "duet";

                return (
                  <div
                    key={line.id}
                    ref={isSel ? activeRowRef : null}
                    onClick={() => {
                      props.onSelectLine(line.id);
                      props.onSelectWordIndex(0);
                    }}
                    style={
                      resolvedSinger
                        ? { borderLeftColor: resolvedSinger.activeColor, borderLeftWidth: 3 }
                        : undefined
                    }
                    className={`px-3 py-1.5 transition-colors cursor-pointer ${
                      isSel ? "bg-[#8B5CF6]/15" : "hover:bg-[#222632]/70"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="w-5 shrink-0 font-mono text-[10px] text-[#A1A1AA]">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <input
                        value={line.text}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => props.onUpdateLineText(line.id, e.target.value)}
                        className="flex-1 min-w-0 bg-transparent text-[#F8FAFC] focus:outline-none focus:bg-[#222632] rounded px-1"
                      />
                      {props.style && props.onUpdateLineStyle && (
                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {(
                            [
                              { id: "male" as const, short: "M", label: "Male", color: props.style.singerPresets.male.activeColor },
                              { id: "female" as const, short: "F", label: "Female", color: props.style.singerPresets.female.activeColor },
                              { id: "duet" as const, short: "T", label: "Together", color: props.style.singerPresets.duet.activeColor },
                            ] as const
                          ).map((opt) => {
                            const active = effectiveRole === opt.id && !line.activeColor;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                title={`Mark only this line as ${opt.label}`}
                                onClick={() =>
                                  props.onUpdateLineStyle?.(line.id, {
                                    singerRole: opt.id,
                                    activeColor: undefined,
                                    inactiveColor: undefined,
                                    fontFamily: undefined,
                                  })
                                }
                                style={
                                  active
                                    ? {
                                        borderColor: opt.color,
                                        backgroundColor: `${opt.color}28`,
                                        color: "#F8FAFC",
                                      }
                                    : undefined
                                }
                                className={`w-5 h-5 rounded border text-[9px] font-bold flex items-center justify-center cursor-pointer ${
                                  active
                                    ? ""
                                    : "bg-[#222632] border-[#303442] text-[#A1A1AA] hover:text-[#F8FAFC]"
                                }`}
                              >
                                {opt.short}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <span className="hidden md:inline font-mono text-[9px] text-[#34D399]/90 shrink-0 tabular-nums">
                        {formatShortTime(line.startMs)}
                      </span>
                      <input
                        type="number"
                        step={50}
                        aria-label="Start ms"
                        value={Math.round(line.startMs)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          props.onUpdateLineTiming(
                            line.id,
                            Math.max(0, Number(e.target.value) || 0),
                            line.endMs,
                            "manual"
                          )
                        }
                        className="w-16 h-6 px-1 rounded bg-[#222632] border border-[#303442] font-mono text-[10px] text-[#F8FAFC]"
                      />
                      <span className="text-[#303442]">→</span>
                      <input
                        type="number"
                        step={50}
                        aria-label="End ms"
                        value={Math.round(line.endMs)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          props.onUpdateLineTiming(
                            line.id,
                            line.startMs,
                            Math.max(0, Number(e.target.value) || 0),
                            "manual"
                          )
                        }
                        className="w-16 h-6 px-1 rounded bg-[#222632] border border-[#303442] font-mono text-[10px] text-[#F8FAFC]"
                      />
                      <span className="hidden xl:inline w-12 text-right font-mono text-[9px] text-[#A1A1AA]">
                        {(durMs / 1000).toFixed(2)}s
                      </span>
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-medium shrink-0 flex items-center gap-1 ${badge.cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                        {badge.label}
                      </span>
                      {issues && issues.length > 0 && (
                        <span title={issues.join(" · ")} className="text-amber-400 shrink-0">
                          <AlertTriangle className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <button
                        type="button"
                        title="Seek & preview line"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onSelectLine(line.id);
                          props.onSeekMs(line.startMs);
                        }}
                        className="text-[#A1A1AA] hover:text-[#34D399] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Reset line timestamp"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onResetLine(line.id);
                        }}
                        className="text-[#A1A1AA] hover:text-amber-300 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete line"
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onDeleteLine(line.id);
                        }}
                        className="text-[#A1A1AA] hover:text-[#FB7185] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Word-by-Word Chips for Selected Line */}
                    {isSel && granularity === "word" && line.words.length > 0 && (
                      <div
                        className="mt-1.5 ml-7 flex flex-wrap items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {line.words.map((w, wi) => {
                          const wActive = wi === selectedWordIndex;
                          const wManual = w.syncStatus === "manual";
                          return (
                            <div
                              key={`${line.id}_chip_${wi}`}
                              onClick={() => {
                                props.onSelectWordIndex(wi);
                                props.onSeekMs(w.startMs);
                              }}
                              className={`px-2 py-0.5 rounded border text-[10px] flex items-center gap-1.5 cursor-pointer ${
                                wActive
                                  ? "bg-[#8B5CF6]/30 border-[#A78BFA] text-[#F8FAFC]"
                                  : wManual
                                  ? "bg-[#34D399]/15 border-[#34D399]/40 text-[#34D399]"
                                  : "bg-[#222632] border-[#303442] text-[#A1A1AA]"
                              }`}
                            >
                              <span className="font-medium">{w.text}</span>
                              <input
                                type="number"
                                step={25}
                                value={Math.round(w.startMs)}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  const ns = Math.max(0, Number(e.target.value) || 0);
                                  props.onUpdateWordTiming(line.id, wi, ns, Math.max(ns + 40, w.endMs));
                                }}
                                className="w-12 bg-[#0D0F15] rounded px-1 font-mono text-[9px] text-[#F8FAFC] focus:outline-none"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Compact Precision Timing Tools */}
          <div className="w-full lg:w-72 shrink-0 border-t lg:border-t-0 lg:border-l border-[#303442] bg-[#141720] p-2.5 flex flex-col gap-2 overflow-y-auto text-[10px]">
            <button
              type="button"
              disabled={!hasAudio || !selectedLine}
              onClick={props.onStampCurrent}
              className="w-full h-8 rounded bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-40 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {granularity === "word" ? "Sync Word (Enter)" : "Sync Current Lyric (Enter)"}
            </button>

            <div className="grid grid-cols-3 gap-1">
              {[-500, -100, -50, 50, 100, 500].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={!selectedLine}
                  onClick={() => props.onNudgeSelected(d)}
                  className="h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] font-mono text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  {d > 0 ? `+${d}` : d}ms
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                disabled={!selectedLine}
                onClick={props.onSetStartToPlayhead}
                className="h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
              >
                Start = Playhead
              </button>
              <button
                type="button"
                disabled={!selectedLine}
                onClick={props.onSetEndToPlayhead}
                className="h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
              >
                End = Playhead
              </button>
              <button
                type="button"
                disabled={!selectedLine}
                onClick={props.onClearSelectedTimestamp}
                className="h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#A1A1AA] hover:text-[#FB7185] disabled:opacity-40 cursor-pointer"
              >
                Clear Timestamp
              </button>
              <button
                type="button"
                disabled={!hasAudio || props.isAiSyncing || !selectedLine}
                onClick={() => props.onRunAiSync(true)}
                className="h-6 rounded bg-[#8B5CF6]/20 hover:bg-[#8B5CF6]/30 border border-[#8B5CF6]/40 text-[#A78BFA] disabled:opacity-40 cursor-pointer"
              >
                AI Sync Section
              </button>
            </div>

            {/* Shift selected & all following lines */}
            {props.onOffsetFromSelectedMs && (
              <div className="space-y-1 pt-1 border-t border-[#303442]">
                <span className="text-[9px] text-[#A1A1AA] block">Shift this & following lines</span>
                <div className="grid grid-cols-4 gap-1">
                  {[-1000, -250, 250, 1000].map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={!selectedLine}
                      onClick={() => props.onOffsetFromSelectedMs?.(d)}
                      className="h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] font-mono text-[9px] text-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                    >
                      {d > 0 ? `+${d / 1000}s` : `${d / 1000}s`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Global Shift */}
            <div className="flex items-center gap-1">
              <span className="text-[#A1A1AA] shrink-0">All ms</span>
              <input
                type="number"
                value={offsetDraft}
                onChange={(e) => setOffsetDraft(e.target.value)}
                className="w-14 h-6 px-1 rounded bg-[#222632] border border-[#303442] font-mono text-[#F8FAFC]"
              />
              <button
                type="button"
                onClick={() => props.onGlobalOffsetMs(-Math.abs(Number(offsetDraft) || 200))}
                className="flex-1 h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] cursor-pointer"
              >
                <ChevronLeft className="w-3 h-3 inline" />
              </button>
              <button
                type="button"
                onClick={() => props.onGlobalOffsetMs(Math.abs(Number(offsetDraft) || 200))}
                className="flex-1 h-6 rounded bg-[#222632] hover:bg-[#292D3B] border border-[#303442] text-[#F8FAFC] cursor-pointer"
              >
                <ChevronRight className="w-3 h-3 inline" />
              </button>
            </div>

            {/* Preferences */}
            <div className="space-y-1 pt-1 border-t border-[#303442]">
              <label className="flex items-center justify-between text-[#A1A1AA] cursor-pointer">
                <span>Auto-advance after sync</span>
                <input
                  type="checkbox"
                  checked={props.autoAdvance}
                  onChange={(e) => props.onAutoAdvanceChange(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
              </label>
              <label className="flex items-center justify-between text-[#A1A1AA] cursor-pointer">
                <span>Pause after each stamp</span>
                <input
                  type="checkbox"
                  checked={props.pauseAfterStamp}
                  onChange={(e) => props.onPauseAfterStampChange(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
              </label>
              <label className="flex items-center justify-between text-[#A1A1AA] cursor-pointer">
                <span>Keep manual on AI re-sync</span>
                <input
                  type="checkbox"
                  checked={props.preserveManualOnAi}
                  onChange={(e) => props.onPreserveManualOnAiChange(e.target.checked)}
                  className="accent-[#8B5CF6]"
                />
              </label>
            </div>

            {/* Reset All with inline confirmation */}
            {confirmResetAll ? (
              <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#303442]">
                <span className="text-[#FB7185]">Reset all?</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      props.onResetAllTimestamps();
                      setConfirmResetAll(false);
                    }}
                    className="h-5 px-2 rounded bg-[#FB7185] text-[#0D0F15] font-semibold cursor-pointer"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    className="h-5 px-2 rounded bg-[#222632] text-[#A1A1AA] cursor-pointer"
                  >
                    No
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[9px] text-[#A1A1AA] pt-1 border-t border-[#303442]">
                <span>Space Play · Enter Stamp · E End · Z Back</span>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(true)}
                  className="text-[#FB7185] hover:underline cursor-pointer shrink-0 ml-1"
                >
                  Reset All
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
