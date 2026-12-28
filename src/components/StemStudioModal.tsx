import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  Drum,
  Guitar,
  Layers,
  Loader2,
  Mic,
  Music2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  computeWaveformPeaks,
  isStemAudible,
  type FiveStemBuffers,
} from "../lib/audioSeparation";
import {
  DEFAULT_FIVE_STEM_MIXER,
  SEPARATION_MODES,
  type FiveStemMixerState,
  type SeparationMode,
  type StemId,
} from "../types/karaoke";

interface StemStudioModalProps {
  open: boolean;
  onClose: () => void;
  songTitle: string;
  audioFileName: string | null;
  durationMs: number;
  separationMode: SeparationMode;
  onChangeSeparationMode: (mode: SeparationMode) => void;
  fiveStems: FiveStemBuffers | null;
  fiveStemsVersion: number;
  isSeparating: boolean;
  progress: number;
  stage: string;
  mixerState: FiveStemMixerState;
  onMixerStateChange: (next: FiveStemMixerState) => void;
  onToggleHiFi: (hiFi: boolean) => void;
  onApplyMix: (state: FiveStemMixerState) => void;
  onDownloadStemWav?: (id: StemId) => void;
  monoFallback: boolean;
}

interface StemMeta {
  id: StemId;
  label: string;
  color: string;
  dimBg: string;
  playedBg: string;
  isVocal?: boolean;
  hasDeReverb?: boolean;
}

const STEM_META: Record<StemId, StemMeta> = {
  leadVocals: {
    id: "leadVocals",
    label: "Lead Vocals",
    color: "#FACC15",
    dimBg: "#121318",
    playedBg: "rgba(250, 204, 21, 0.14)",
    isVocal: true,
    hasDeReverb: true,
  },
  backingVocals: {
    id: "backingVocals",
    label: "Backing Vocals",
    color: "#F59E0B",
    dimBg: "#121318",
    playedBg: "rgba(245, 158, 11, 0.13)",
    isVocal: true,
    hasDeReverb: true,
  },
  bass: {
    id: "bass",
    label: "Bass",
    color: "#FB923C",
    dimBg: "#121318",
    playedBg: "rgba(251, 146, 60, 0.14)",
  },
  drums: {
    id: "drums",
    label: "Drums",
    color: "#22C55E",
    dimBg: "#121318",
    playedBg: "rgba(34, 197, 94, 0.14)",
  },
  other: {
    id: "other",
    label: "Other",
    color: "#A78BFA",
    dimBg: "#121318",
    playedBg: "rgba(167, 139, 250, 0.14)",
  },
};

const VOCALS_GROUP_COLOR = "#EAB308";
const VOCALS_GROUP_PLAYED_BG = "rgba(234, 179, 8, 0.14)";

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function cloneMixer(state: FiveStemMixerState): FiveStemMixerState {
  return {
    ...state,
    stems: {
      leadVocals: { ...state.stems.leadVocals },
      backingVocals: { ...state.stems.backingVocals },
      bass: { ...state.stems.bass },
      drums: { ...state.stems.drums },
      other: { ...state.stems.other },
    },
  };
}

/** Mix presets modeled after common karaoke / practice workflows */
function applyPreset(
  prev: FiveStemMixerState,
  preset: "karaoke" | "instrumental" | "guide" | "acapella" | "full"
): FiveStemMixerState {
  const next = cloneMixer(prev);
  next.vocalsGroupMuted = false;
  next.vocalsGroupSolo = false;
  next.vocalsGroupVolume = 1;
  (Object.keys(next.stems) as StemId[]).forEach((id) => {
    next.stems[id].muted = false;
    next.stems[id].solo = false;
  });

  switch (preset) {
    case "karaoke":
      next.stems.leadVocals.volume = 0;
      next.stems.leadVocals.deReverb = true;
      next.stems.backingVocals.volume = 0.4;
      next.stems.bass.volume = 1;
      next.stems.drums.volume = 1;
      next.stems.other.volume = 1;
      break;
    case "instrumental":
      next.stems.leadVocals.volume = 0;
      next.stems.backingVocals.volume = 0;
      next.stems.bass.volume = 1;
      next.stems.drums.volume = 1;
      next.stems.other.volume = 1;
      break;
    case "guide":
      next.stems.leadVocals.volume = 0.28;
      next.stems.leadVocals.deReverb = true;
      next.stems.backingVocals.volume = 0.55;
      next.stems.bass.volume = 1;
      next.stems.drums.volume = 1;
      next.stems.other.volume = 1;
      break;
    case "acapella":
      next.stems.leadVocals.volume = 1;
      next.stems.backingVocals.volume = 0.9;
      next.stems.bass.volume = 0;
      next.stems.drums.volume = 0;
      next.stems.other.volume = 0;
      break;
    case "full":
      next.stems.leadVocals.volume = 1;
      next.stems.backingVocals.volume = 1;
      next.stems.bass.volume = 1;
      next.stems.drums.volume = 1;
      next.stems.other.volume = 1;
      break;
  }
  return next;
}

/** Compact rotary pan knob matching the screenshot */
function PanKnob({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (val: number) => void;
  disabled?: boolean;
}) {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    e.preventDefault();
    dragRef.current = { startY: e.clientY, startVal: value };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const next = Math.max(-1, Math.min(1, dragRef.current.startVal + dy / 55));
    onChange(Math.round(next * 20) / 20);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const angleDeg = value * 135;
  const label =
    Math.abs(value) < 0.04
      ? "C"
      : value < 0
      ? `L${Math.round(Math.abs(value) * 100)}`
      : `R${Math.round(value * 100)}`;

  return (
    <button
      type="button"
      title={`Pan: ${label} (drag vertically, double-click to center)`}
      disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={() => onChange(0)}
      className="relative w-7 h-7 rounded-full bg-[#242834] border border-[#3B4052] hover:border-[#646B82] flex items-center justify-center shrink-0 cursor-ns-resize disabled:opacity-40 transition-colors"
    >
      <div
        className="w-full h-full flex items-start justify-center"
        style={{ transform: `rotate(${angleDeg}deg)` }}
      >
        <span className="w-[2px] h-2 rounded-full bg-[#CBD5E1] mt-[3px]" />
      </div>
      <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span className="w-1.5 h-1.5 rounded-full bg-[#101218] border border-[#4B5266]" />
      </span>
    </button>
  );
}

/** Segmented vertical-bar waveform canvas matching the screenshot aesthetic */
function StemWaveformCanvas({
  peaks,
  color,
  playedBg,
  progressRatio,
  dimmed,
  loopRange,
}: {
  peaks: Float32Array | null;
  color: string;
  playedBg: string;
  progressRatio: number;
  dimmed: boolean;
  loopRange: [number, number] | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 800, h: 72 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, Math.round(entry.contentRect.width));
        const h = Math.max(40, Math.round(entry.contentRect.height));
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    const playX = Math.max(0, Math.min(size.w, progressRatio * size.w));

    // Played region tint on left of playhead
    if (playX > 0) {
      ctx.fillStyle = playedBg;
      ctx.fillRect(0, 0, playX, size.h);
    }

    // Loop highlight band
    if (loopRange) {
      const lx1 = Math.max(0, Math.min(size.w, loopRange[0] * size.w));
      const lx2 = Math.max(lx1, Math.min(size.w, loopRange[1] * size.w));
      ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
      ctx.fillRect(lx1, 0, lx2 - lx1, size.h);
      ctx.fillStyle = "rgba(255, 255, 255, 0.55)";
      ctx.fillRect(lx1, 0, 1.5, size.h);
      ctx.fillRect(lx2 - 1.5, 0, 1.5, size.h);
    }

    const midY = size.h / 2;

    if (!peaks || peaks.length === 0) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
      ctx.fillRect(0, midY - 0.5, size.w, 1);
      return;
    }

    // Draw crisp segmented vertical bars (like screenshot)
    const barW = 3;
    const gap = 3;
    const step = barW + gap;
    const count = Math.floor(size.w / step);
    const maxBarH = size.h * 0.78;

    ctx.save();
    ctx.globalAlpha = dimmed ? 0.25 : 0.94;
    ctx.fillStyle = color;

    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1);
      const pIdx = Math.min(peaks.length - 1, Math.floor(t * (peaks.length - 1)));
      const v = peaks[pIdx];
      const x = i * step + 1;
      if (v < 0.03) {
        // Subtle dotted floor line in silent passages
        if (i % 2 === 0) {
          ctx.globalAlpha = dimmed ? 0.12 : 0.35;
          ctx.fillRect(x, midY - 0.75, barW, 1.5);
          ctx.globalAlpha = dimmed ? 0.25 : 0.94;
        }
        continue;
      }
      const h = Math.max(3, Math.pow(v, 0.85) * maxBarH);
      const y = midY - h / 2;
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, barW, h, 1);
      } else {
        ctx.rect(x, y, barW, h);
      }
      ctx.fill();
    }
    ctx.restore();
  }, [peaks, color, playedBg, progressRatio, dimmed, loopRange, size]);

  return <canvas ref={canvasRef} className="w-full h-full block" />;
}

/** Small colored stem icon tile */
function StemIconTile({ kind, color }: { kind: "vocals" | StemId; color: string }) {
  const Icon =
    kind === "vocals" || kind === "leadVocals" || kind === "backingVocals"
      ? Mic
      : kind === "bass"
      ? Guitar
      : kind === "drums"
      ? Drum
      : Music2;

  return (
    <div
      className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 border"
      style={{
        backgroundColor: `${color}1A`,
        borderColor: `${color}40`,
        color,
      }}
    >
      <Icon className="w-3.5 h-3.5" />
    </div>
  );
}

/** Colored volume range slider matching the screenshot lanes */
function StemVolumeSlider({
  value,
  color,
  muted,
  onChange,
}: {
  value: number;
  color: string;
  muted?: boolean;
  onChange: (v: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, (value / 1.5) * 100));
  const fillCol = muted ? "#475569" : color;

  return (
    <div className="relative flex-1 flex items-center h-6 min-w-[72px]">
      <div className="w-full h-[4px] rounded-full bg-[#2A2F3D] overflow-hidden">
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{ width: `${pct}%`, backgroundColor: fillCol }}
        />
      </div>
      <div
        className="absolute w-3.5 h-3.5 rounded-full border-2 border-[#0E1016] shadow pointer-events-none"
        style={{
          left: `calc(${pct}% - 7px)`,
          backgroundColor: muted ? "#64748B" : value > 0.01 ? "#CBD5E1" : "#64748B",
        }}
      />
      <input
        type="range"
        min={0}
        max={1.5}
        step={0.01}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        aria-label="Stem volume"
      />
    </div>
  );
}

export function StemStudioModal({
  open,
  onClose,
  songTitle,
  audioFileName,
  durationMs,
  separationMode,
  onChangeSeparationMode,
  fiveStems,
  fiveStemsVersion,
  isSeparating,
  progress,
  stage,
  mixerState,
  onMixerStateChange,
  onToggleHiFi,
  onApplyMix,
  onDownloadStemWav,
  monoFallback,
}: StemStudioModalProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [masterVolume, setMasterVolume] = useState(1);
  const [masterMuted, setMasterMuted] = useState(false);
  const [loopStartMs, setLoopStartMs] = useState<number | null>(null);
  const [loopEndMs, setLoopEndMs] = useState<number | null>(null);
  const [loopSelectMode, setLoopSelectMode] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  // Refs for real-time WebAudio 5-stem playback
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const sourcesRef = useRef<Partial<Record<StemId, AudioBufferSourceNode>>>({});
  const stemGainsRef = useRef<Partial<Record<StemId, GainNode>>>({});
  const stemPannersRef = useRef<Partial<Record<StemId, StereoPannerNode>>>({});
  const startedAtCtxTimeRef = useRef(0);
  const startedOffsetSecRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const mixerRef = useRef<FiveStemMixerState>(mixerState);
  mixerRef.current = mixerState;
  const masterVolRef = useRef(masterVolume);
  masterVolRef.current = masterVolume;
  const masterMutedRef = useRef(masterMuted);
  masterMutedRef.current = masterMuted;
  const loopRef = useRef<[number | null, number | null]>([loopStartMs, loopEndMs]);
  loopRef.current = [loopStartMs, loopEndMs];
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;

  // Waveform area drag state for seeking / loop selection
  const laneAreaRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<{ kind: "seek" | "loop"; anchorMs: number } | null>(null);

  const effectiveDurationMs = useMemo(() => {
    if (fiveStems?.leadVocals) {
      return Math.round(fiveStems.leadVocals.duration * 1000);
    }
    return Math.max(1000, durationMs);
  }, [fiveStems, fiveStemsVersion, durationMs]);

  // Compute crisp segmented waveform peaks for each stem once per separation version
  const stemPeaks = useMemo(() => {
    if (!fiveStems) return null;
    const buckets = 260;
    const lead = computeWaveformPeaks(fiveStems.leadVocals, buckets);
    const backing = computeWaveformPeaks(fiveStems.backingVocals, buckets);
    const bass = computeWaveformPeaks(fiveStems.bass, buckets);
    const drums = computeWaveformPeaks(fiveStems.drums, buckets);
    const other = computeWaveformPeaks(fiveStems.other, buckets);
    const vocals = new Float32Array(buckets);
    for (let i = 0; i < buckets; i++) {
      vocals[i] = Math.min(1, Math.max(lead[i], backing[i] * 0.92));
    }
    return { vocals, leadVocals: lead, backingVocals: backing, bass, drums, other };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fiveStems, fiveStemsVersion]);

  const stopSourcesOnly = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const srcs = sourcesRef.current;
    (Object.keys(srcs) as StemId[]).forEach((id) => {
      try {
        srcs[id]?.stop();
        srcs[id]?.disconnect();
      } catch {
        // already stopped
      }
    });
    sourcesRef.current = {};
  }, []);

  const syncLiveAudioParams = useCallback((state: FiveStemMixerState) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    const ids: StemId[] = ["leadVocals", "backingVocals", "bass", "drums", "other"];
    for (const id of ids) {
      const gainNode = stemGainsRef.current[id];
      const panNode = stemPannersRef.current[id];
      const ch = state.stems[id];
      if (gainNode) {
        const audible = isStemAudible(id, state);
        const isVoc = id === "leadVocals" || id === "backingVocals";
        const target = audible ? ch.volume * (isVoc ? state.vocalsGroupVolume : 1) : 0;
        gainNode.gain.setTargetAtTime(Math.max(0, target), now, 0.015);
      }
      if (panNode) {
        panNode.pan.setTargetAtTime(Math.max(-1, Math.min(1, ch.pan || 0)), now, 0.015);
      }
    }
    if (masterGainRef.current) {
      masterGainRef.current.gain.setTargetAtTime(
        masterMutedRef.current ? 0 : masterVolRef.current,
        now,
        0.015
      );
    }
  }, []);

  useEffect(() => {
    syncLiveAudioParams(mixerState);
  }, [mixerState, masterVolume, masterMuted, syncLiveAudioParams]);

  const startPlaybackFrom = useCallback(
    (offsetMs: number) => {
      if (!fiveStems) return;
      stopSourcesOnly();

      let ctx = audioCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const mg = ctx.createGain();
        mg.gain.value = masterMutedRef.current ? 0 : masterVolRef.current;
        mg.connect(ctx.destination);
        masterGainRef.current = mg;
      }
      if (ctx.state === "suspended") {
        void ctx.resume();
      }

      const maxSec = Math.max(0.05, fiveStems.leadVocals.duration - 0.02);
      const startSec = Math.max(0, Math.min(maxSec, offsetMs / 1000));
      const ids: StemId[] = ["leadVocals", "backingVocals", "bass", "drums", "other"];

      const mState = mixerRef.current;
      const newSources: Partial<Record<StemId, AudioBufferSourceNode>> = {};
      const newGains: Partial<Record<StemId, GainNode>> = {};
      const newPans: Partial<Record<StemId, StereoPannerNode>> = {};

      for (const id of ids) {
        const buf = fiveStems[id];
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, mState.stems[id].pan || 0));

        const gain = ctx.createGain();
        const audible = isStemAudible(id, mState);
        const isVoc = id === "leadVocals" || id === "backingVocals";
        gain.gain.value = audible ? mState.stems[id].volume * (isVoc ? mState.vocalsGroupVolume : 1) : 0;

        src.connect(panner);
        panner.connect(gain);
        gain.connect(masterGainRef.current!);
        src.start(0, startSec);

        newSources[id] = src;
        newGains[id] = gain;
        newPans[id] = panner;
      }

      sourcesRef.current = newSources;
      stemGainsRef.current = newGains;
      stemPannersRef.current = newPans;
      startedAtCtxTimeRef.current = ctx.currentTime;
      startedOffsetSecRef.current = startSec;
      setIsPlaying(true);
      isPlayingRef.current = true;
      setPlayheadMs(Math.round(startSec * 1000));

      const tick = () => {
        if (!isPlayingRef.current || !audioCtxRef.current) return;
        const elapsed = audioCtxRef.current.currentTime - startedAtCtxTimeRef.current;
        const curMs = (startedOffsetSecRef.current + elapsed) * 1000;
        const [lStart, lEnd] = loopRef.current;
        if (lStart !== null && lEnd !== null && lEnd > lStart + 250 && curMs >= lEnd) {
          startPlaybackFrom(lStart);
          return;
        }
        if (curMs >= effectiveDurationMs) {
          if (lStart !== null && lEnd !== null && lEnd > lStart + 250) {
            startPlaybackFrom(lStart);
          } else {
            stopSourcesOnly();
            setIsPlaying(false);
            isPlayingRef.current = false;
            setPlayheadMs(0);
          }
          return;
        }
        setPlayheadMs(curMs);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [fiveStems, effectiveDurationMs, stopSourcesOnly]
  );

  const pausePlayback = useCallback(() => {
    stopSourcesOnly();
    setIsPlaying(false);
    isPlayingRef.current = false;
  }, [stopSourcesOnly]);

  const togglePlay = useCallback(() => {
    if (!fiveStems || isSeparating) return;
    if (isPlayingRef.current) {
      pausePlayback();
    } else {
      startPlaybackFrom(playheadMs >= effectiveDurationMs - 100 ? 0 : playheadMs);
    }
  }, [fiveStems, isSeparating, pausePlayback, startPlaybackFrom, playheadMs, effectiveDurationMs]);

  const seekToMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(effectiveDurationMs, ms));
      setPlayheadMs(clamped);
      if (isPlayingRef.current) {
        startPlaybackFrom(clamped);
      }
    },
    [effectiveDurationMs, startPlaybackFrom]
  );

  // Clean up WebAudio on modal close or unmount
  useEffect(() => {
    if (!open) {
      pausePlayback();
      setExportMenuOpen(false);
      setLoopSelectMode(false);
    }
  }, [open, pausePlayback]);

  useEffect(() => {
    if (isSeparating) pausePlayback();
  }, [isSeparating, pausePlayback]);

  useEffect(() => {
    return () => {
      stopSourcesOnly();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
      audioCtxRef.current = null;
    };
  }, [stopSourcesOnly]);

  // Keyboard shortcuts inside modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Escape") {
        if (exportMenuOpen) setExportMenuOpen(false);
        else if (loopSelectMode) setLoopSelectMode(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, togglePlay, exportMenuOpen, loopSelectMode, onClose]);

  const clientXToMs = useCallback(
    (clientX: number) => {
      const el = laneAreaRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return ratio * effectiveDurationMs;
    },
    [effectiveDurationMs]
  );

  const handleTimelinePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!fiveStems || isSeparating) return;
    e.preventDefault();
    const ms = clientXToMs(e.clientX);
    const shouldLoop = loopSelectMode || e.shiftKey;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (shouldLoop) {
      dragModeRef.current = { kind: "loop", anchorMs: ms };
      setLoopStartMs(ms);
      setLoopEndMs(ms);
    } else {
      dragModeRef.current = { kind: "seek", anchorMs: ms };
      seekToMs(ms);
    }
  };

  const handleTimelinePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const ms = clientXToMs(e.clientX);
    if (mode.kind === "loop") {
      setLoopStartMs(Math.min(mode.anchorMs, ms));
      setLoopEndMs(Math.max(mode.anchorMs, ms));
    } else {
      setPlayheadMs(ms);
    }
  };

  const handleTimelinePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const ms = clientXToMs(e.clientX);
    if (mode.kind === "loop") {
      const a = Math.min(mode.anchorMs, ms);
      const b = Math.max(mode.anchorMs, ms);
      if (b - a < 400) {
        setLoopStartMs(null);
        setLoopEndMs(null);
      } else {
        setLoopStartMs(a);
        setLoopEndMs(b);
        setLoopSelectMode(false);
        seekToMs(a);
      }
    } else if (isPlayingRef.current) {
      startPlaybackFrom(ms);
    }
    dragModeRef.current = null;
  };

  const updateStem = (id: StemId, patch: Partial<FiveStemMixerState["stems"][StemId]>) => {
    const next = cloneMixer(mixerState);
    next.stems[id] = { ...next.stems[id], ...patch };
    onMixerStateChange(next);
  };

  const updateVocalsGroup = (
    patch: Partial<
      Pick<
        FiveStemMixerState,
        "vocalsGroupExpanded" | "vocalsGroupMuted" | "vocalsGroupSolo" | "vocalsGroupVolume"
      >
    >
  ) => {
    onMixerStateChange({ ...mixerState, ...patch });
  };

  const handleResetAll = () => {
    setLoopStartMs(null);
    setLoopEndMs(null);
    setLoopSelectMode(false);
    onMixerStateChange(cloneMixer({ ...DEFAULT_FIVE_STEM_MIXER, hiFi: mixerState.hiFi }));
  };

  const handleApplyAndClose = () => {
    pausePlayback();
    onApplyMix(mixerState);
  };

  const handleLoopToggle = (e: ReactMouseEvent) => {
    e.stopPropagation();
    if (loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs + 250) {
      setLoopStartMs(null);
      setLoopEndMs(null);
      setLoopSelectMode(false);
    } else {
      setLoopSelectMode((v) => !v);
    }
  };

  if (!open) return null;

  const progressRatio = Math.max(0, Math.min(1, playheadMs / Math.max(1, effectiveDurationMs)));
  const hasLoop = loopStartMs !== null && loopEndMs !== null && loopEndMs > loopStartMs + 250;
  const loopRange: [number, number] | null = hasLoop
    ? [loopStartMs / Math.max(1, effectiveDurationMs), loopEndMs / Math.max(1, effectiveDurationMs)]
    : null;

  // Build crisp ruler ticks (approx 12 major labels across song length)
  const totalSec = effectiveDurationMs / 1000;
  const majorIntervalSec =
    totalSec <= 45 ? 5 : totalSec <= 120 ? 15 : totalSec <= 240 ? 20 : totalSec <= 420 ? 30 : 60;
  const majorTicks: number[] = [];
  for (let s = majorIntervalSec; s < totalSec; s += majorIntervalSec) {
    majorTicks.push(s);
  }
  const minorCount = 96;

  const vocalsAnyAudible =
    isStemAudible("leadVocals", mixerState) || isStemAudible("backingVocals", mixerState);

  const renderStemRow = (id: StemId, isSubRow = false) => {
    const meta = STEM_META[id];
    const ch = mixerState.stems[id];
    const audible = isStemAudible(id, mixerState);
    const peaks = stemPeaks ? stemPeaks[id] : null;
    const isMuted = ch.muted || (meta.isVocal && mixerState.vocalsGroupMuted);

    return (
      <div
        key={id}
        className={`flex items-stretch border-b border-[#1E222E] ${
          isSubRow ? "h-[74px] bg-[#0F1117]" : "h-[78px] bg-[#11141C]"
        }`}
      >
        {/* Left Mixer Control Strip */}
        <div className="w-[292px] shrink-0 px-3 flex items-center gap-2.5 border-r border-[#1F2330] group">
          <div className={`w-[86px] shrink-0 flex flex-col justify-center gap-1 ${isSubRow ? "pl-1" : ""}`}>
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[#F1F5F9] leading-tight truncate">
                {meta.label}
              </span>
              {onDownloadStemWav && fiveStems && (
                <button
                  type="button"
                  onClick={() => onDownloadStemWav(id)}
                  title={`Download ${meta.label} WAV`}
                  className="opacity-0 group-hover:opacity-100 text-[#94A3B8] hover:text-white transition-opacity cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                </button>
              )}
            </div>
            {meta.hasDeReverb && (
              <button
                type="button"
                onClick={() => updateStem(id, { deReverb: !ch.deReverb })}
                className={`self-start h-[18px] px-1.5 rounded text-[8.5px] font-bold tracking-wider uppercase flex items-center gap-1 border transition-colors cursor-pointer ${
                  ch.deReverb
                    ? "bg-[#EAB308]/20 border-[#EAB308]/60 text-[#FDE047]"
                    : "bg-[#1A1D27] border-[#303545] text-[#94A3B8] hover:text-[#E2E8F0]"
                }`}
                title="Reduce room reverb & vocal echo tail"
              >
                <Layers className="w-2.5 h-2.5" />
                DE-REVERB
              </button>
            )}
          </div>

          <StemIconTile kind={id} color={meta.color} />

          <StemVolumeSlider
            value={ch.volume}
            color={meta.color}
            muted={isMuted || !audible}
            onChange={(v) => updateStem(id, { volume: v })}
          />

          {/* Stacked S / M buttons */}
          <div className="flex flex-col gap-[3px] shrink-0">
            <button
              type="button"
              onClick={() => updateStem(id, { solo: !ch.solo })}
              title={`Solo ${meta.label}`}
              className={`w-[20px] h-[18px] rounded-[3px] text-[9.5px] font-bold border transition-colors cursor-pointer ${
                ch.solo
                  ? "bg-[#EAB308] border-[#FACC15] text-[#0A0C12]"
                  : "bg-[#171A23] border-[#313646] text-[#CBD5E1] hover:border-[#64748B]"
              }`}
            >
              S
            </button>
            <button
              type="button"
              onClick={() => updateStem(id, { muted: !ch.muted })}
              title={`Mute ${meta.label}`}
              className={`w-[20px] h-[18px] rounded-[3px] text-[9.5px] font-bold border transition-colors cursor-pointer ${
                ch.muted
                  ? "bg-[#EF4444] border-[#F87171] text-white"
                  : "bg-[#171A23] border-[#313646] text-[#CBD5E1] hover:border-[#64748B]"
              }`}
            >
              M
            </button>
          </div>

          <PanKnob
            value={ch.pan}
            onChange={(pan) => updateStem(id, { pan })}
            disabled={!audible}
          />
        </div>

        {/* Right Waveform Lane */}
        <div className="flex-1 min-w-0 relative bg-[#0B0D12]">
          <StemWaveformCanvas
            peaks={peaks}
            color={meta.color}
            playedBg={meta.playedBg}
            progressRatio={progressRatio}
            dimmed={!audible || ch.volume <= 0.01}
            loopRange={loopRange}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0A0C12] text-[#F8FAFC] flex flex-col select-none">
      {/* Top Toolbar */}
      <div className="h-[58px] shrink-0 px-4 bg-[#0B0D13] border-b border-[#202430] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-md bg-gradient-to-br from-[#FACC15] via-[#22C55E] to-[#8B5CF6] flex items-center justify-center">
              <Sliders className="w-4 h-4 text-[#0A0C12]" />
            </div>
            <span className="text-[15px] font-bold tracking-tight text-white">
              Vocal Studio
            </span>
          </div>

          <button
            type="button"
            onClick={handleLoopToggle}
            className={`h-8 px-3 rounded-md border text-[11.5px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
              hasLoop || loopSelectMode
                ? "bg-[#8B5CF6]/20 border-[#8B5CF6] text-[#DDD6FE]"
                : "bg-[#141720] border-[#262B3A] text-[#E2E8F0] hover:bg-[#1C202C]"
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            {hasLoop ? "Clear Loop" : loopSelectMode ? "Drag Loop..." : "Start Loop"}
          </button>
        </div>

        {/* Center Quick Presets */}
        <div className="hidden lg:flex items-center gap-1.5">
          {(
            [
              { id: "karaoke", label: "Karaoke" },
              { id: "instrumental", label: "Pure Inst." },
              { id: "guide", label: "Guide Vocal" },
              { id: "acapella", label: "Acapella" },
              { id: "full", label: "Full Mix" },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onMixerStateChange(applyPreset(mixerState, preset.id))}
              className="h-8 px-3 rounded-md bg-[#141720] hover:bg-[#1E2230] border border-[#262B3A] text-[11.5px] font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Right Controls: Mode, 5 STEMS badge, Hi-Fi toggle, Close */}
        <div className="flex items-center gap-2 shrink-0">
          <select
            value={separationMode}
            disabled={isSeparating}
            onChange={(e) => onChangeSeparationMode(e.target.value as SeparationMode)}
            className="h-8 px-2.5 rounded-md bg-[#141720] border border-[#262B3A] text-[11.5px] font-medium text-[#E2E8F0] focus:outline-none focus:border-[#8B5CF6] cursor-pointer disabled:opacity-50"
            title="Vocal separation algorithm"
          >
            {SEPARATION_MODES.filter((m) => m.id !== "original").map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          <div className="h-8 px-2.5 rounded-md bg-[#141720] border border-[#262B3A] flex items-center text-[10.5px] font-bold tracking-wider uppercase text-[#E2E8F0]">
            5 STEMS
          </div>

          <button
            type="button"
            disabled={isSeparating}
            onClick={() => onToggleHiFi(!mixerState.hiFi)}
            title="Hi-Fi mode uses higher-resolution 4096-FFT separation"
            className={`h-8 px-2.5 rounded-md border flex items-center gap-2 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
              mixerState.hiFi
                ? "bg-[#1C192E] border-[#8B5CF6]/70 text-[#DDD6FE]"
                : "bg-[#141720] border-[#262B3A] text-[#94A3B8] hover:text-white"
            }`}
          >
            <Sparkles className="w-3 h-3 text-[#A78BFA]" />
            <span>Hi-Fi</span>
            <span
              className={`w-7 h-4 rounded-full p-[2px] flex items-center transition-colors ${
                mixerState.hiFi ? "bg-[#8B5CF6] justify-end" : "bg-[#2A2F3D] justify-start"
              }`}
            >
              <span className="w-3 h-3 rounded-full bg-white shadow" />
            </span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-md bg-[#141720] hover:bg-[#222634] border border-[#262B3A] flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
            title="Close studio (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Hints + Timeline Ruler Row */}
      <div className="h-[58px] shrink-0 bg-[#0A0C12] border-b border-[#1E222E] flex items-stretch">
        <div className="w-[292px] shrink-0 px-3 py-1.5 flex flex-col justify-center gap-[1px] text-[10.5px] leading-[1.3] text-[#94A3B8] border-r border-[#1F2330]">
          <div>
            <span className="text-[#CBD5E1] font-semibold">S</span>: Solo &nbsp;·&nbsp;{" "}
            <span className="text-[#CBD5E1] font-semibold">M</span>: Mute
          </div>
          <div className="text-[#94A3B8]">
            {loopSelectMode ? "Drag across tracks to mark loop." : "Click to seek · Shift+drag to loop."}
          </div>
          <div className="text-[#64748B]">Space: Play / Pause · Esc: Close</div>
        </div>

        {/* Ruler */}
        <div
          className={`flex-1 min-w-0 relative bg-[#0B0D13] ${
            loopSelectMode ? "cursor-crosshair" : "cursor-pointer"
          }`}
          onPointerDown={handleTimelinePointerDown}
          onPointerMove={handleTimelinePointerMove}
          onPointerUp={handleTimelinePointerUp}
          onPointerCancel={handleTimelinePointerUp}
        >
          {/* Minor ticks */}
          <div className="absolute inset-x-0 bottom-0 h-5 flex items-end justify-between pointer-events-none px-[1px]">
            {Array.from({ length: minorCount }).map((_, idx) => (
              <div
                key={idx}
                className={`w-px ${idx % 4 === 0 ? "h-4 bg-[#3D4354]" : "h-2 bg-[#232836]"}`}
              />
            ))}
          </div>

          {/* Major time labels */}
          {majorTicks.map((sec) => {
            const pct = (sec / Math.max(1, totalSec)) * 100;
            return (
              <div
                key={sec}
                className="absolute top-1.5 -translate-x-1/2 text-[9.5px] font-mono text-[#64748B] pointer-events-none"
                style={{ left: `${pct}%` }}
              >
                {formatClock(sec * 1000)}
              </div>
            );
          })}

          {/* Loop region marker on ruler */}
          {loopRange && (
            <div
              className="absolute inset-y-0 bg-[#8B5CF6]/20 border-x border-[#A78BFA]/70 pointer-events-none"
              style={{
                left: `${loopRange[0] * 100}%`,
                width: `${(loopRange[1] - loopRange[0]) * 100}%`,
              }}
            />
          )}

          {/* Crisp white playhead cap */}
          <div
            className="absolute inset-y-0 w-[2px] bg-white pointer-events-none shadow-[0_0_6px_rgba(255,255,255,0.6)]"
            style={{ left: `calc(${progressRatio * 100}% - 1px)` }}
          />
        </div>
      </div>

      {/* Stem Lanes Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden relative bg-[#0B0D12]">
        <div className="relative min-h-full">
        {/* Interactive transparent overlay covering waveform area for seeking/looping + continuous white playhead */}
        <div
          ref={laneAreaRef}
          onPointerDown={handleTimelinePointerDown}
          onPointerMove={handleTimelinePointerMove}
          onPointerUp={handleTimelinePointerUp}
          onPointerCancel={handleTimelinePointerUp}
          className={`absolute top-0 bottom-0 left-[292px] right-0 z-10 ${
            loopSelectMode ? "cursor-crosshair" : "cursor-pointer"
          }`}
        >
          {/* Vertical white playhead line across every lane */}
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-white pointer-events-none shadow-[0_0_8px_rgba(255,255,255,0.55)]"
            style={{ left: `calc(${progressRatio * 100}% - 1px)` }}
          />
        </div>

        {/* Loading / Separating Overlay */}
        {isSeparating && (
          <div className="absolute inset-0 z-30 bg-[#0A0C12]/88 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="w-full max-w-md rounded-xl bg-[#141720] border border-[#2A2F3D] p-6 space-y-4 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-[#8B5CF6]/15 border border-[#8B5CF6]/40 flex items-center justify-center">
                  <Loader2 className="w-5 h-5 text-[#A78BFA] animate-spin" />
                </div>
                <div>
                  <h3 className="text-[14px] font-semibold text-white">
                    {mixerState.hiFi ? "Separating Hi-Fi 5 Stems..." : "Separating 5 Audio Stems..."}
                  </h3>
                  <p className="text-[11.5px] text-[#94A3B8]">{stage || "Analyzing spectral energy"}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="h-2 rounded-full bg-[#0A0C12] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#FACC15] via-[#22C55E] to-[#8B5CF6] transition-[width] duration-150"
                    style={{ width: `${Math.max(4, progress)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[10.5px] font-mono text-[#94A3B8]">
                  <span>Lead · Backing · Bass · Drums · Other</span>
                  <span className="text-white">{progress}%</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Group Row: Vocals */}
        <div className="flex items-stretch h-[82px] bg-[#131620] border-b border-[#1E222E]">
          <div className="w-[292px] shrink-0 px-3 flex items-center gap-2.5 border-r border-[#1F2330]">
            <div className="w-[86px] shrink-0 flex flex-col justify-center gap-1">
              <span className="text-[12px] font-bold text-white leading-tight">Vocals</span>
              <button
                type="button"
                onClick={() => updateVocalsGroup({ vocalsGroupExpanded: !mixerState.vocalsGroupExpanded })}
                className="self-start h-[18px] px-1.5 rounded text-[8.5px] font-bold tracking-wider uppercase flex items-center gap-0.5 bg-[#EAB308]/20 border border-[#EAB308]/60 text-[#FDE047] hover:bg-[#EAB308]/30 cursor-pointer"
                title="Expand or collapse Lead & Backing Vocals"
              >
                GROUP
                {mixerState.vocalsGroupExpanded ? (
                  <ChevronUp className="w-2.5 h-2.5" />
                ) : (
                  <ChevronDown className="w-2.5 h-2.5" />
                )}
              </button>
            </div>

            <StemIconTile kind="vocals" color={VOCALS_GROUP_COLOR} />

            <StemVolumeSlider
              value={mixerState.vocalsGroupVolume}
              color={VOCALS_GROUP_COLOR}
              muted={mixerState.vocalsGroupMuted || !vocalsAnyAudible}
              onChange={(v) => updateVocalsGroup({ vocalsGroupVolume: v })}
            />

            <div className="flex flex-col gap-[3px] shrink-0">
              <button
                type="button"
                onClick={() => updateVocalsGroup({ vocalsGroupSolo: !mixerState.vocalsGroupSolo })}
                title="Solo Vocals group"
                className={`w-[20px] h-[18px] rounded-[3px] text-[9.5px] font-bold border transition-colors cursor-pointer ${
                  mixerState.vocalsGroupSolo
                    ? "bg-[#EAB308] border-[#FACC15] text-[#0A0C12]"
                    : "bg-[#171A23] border-[#313646] text-[#CBD5E1] hover:border-[#64748B]"
                }`}
              >
                S
              </button>
              <button
                type="button"
                onClick={() => updateVocalsGroup({ vocalsGroupMuted: !mixerState.vocalsGroupMuted })}
                title="Mute Vocals group"
                className={`w-[20px] h-[18px] rounded-[3px] text-[9.5px] font-bold border transition-colors cursor-pointer ${
                  mixerState.vocalsGroupMuted
                    ? "bg-[#EF4444] border-[#F87171] text-white"
                    : "bg-[#171A23] border-[#313646] text-[#CBD5E1] hover:border-[#64748B]"
                }`}
              >
                M
              </button>
            </div>

            <div className="w-7 h-7 flex items-center justify-center text-[9px] font-mono text-[#64748B]">
              GRP
            </div>
          </div>

          <div className="flex-1 min-w-0 relative bg-[#0B0D12]">
            <StemWaveformCanvas
              peaks={stemPeaks ? stemPeaks.vocals : null}
              color={VOCALS_GROUP_COLOR}
              playedBg={VOCALS_GROUP_PLAYED_BG}
              progressRatio={progressRatio}
              dimmed={!vocalsAnyAudible || mixerState.vocalsGroupVolume <= 0.01}
              loopRange={loopRange}
            />
          </div>
        </div>

        {/* Collapsible Sub-Tracks */}
        {mixerState.vocalsGroupExpanded && (
          <>
            {renderStemRow("leadVocals", true)}
            {renderStemRow("backingVocals", true)}
          </>
        )}

        {/* Bass / Drums / Other */}
        {renderStemRow("bass")}
        {renderStemRow("drums")}
        {renderStemRow("other")}
        </div>
      </div>

      {/* Bottom Transport & Apply Bar */}
      <div className="shrink-0 bg-[#0B0D13] border-t border-[#202430] px-5 pt-2.5 pb-3 space-y-2">
        <div className="flex items-center justify-between gap-4">
          {/* Left Track Info */}
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium text-[#E2E8F0] truncate">
              {songTitle || audioFileName || "Loaded Track"}
            </div>
            <div className="text-[10.5px] text-[#64748B] flex items-center gap-2">
              <span>{mixerState.hiFi ? "Hi-Fi 4096-FFT" : "Standard 2048-FFT"}</span>
              {monoFallback && (
                <span className="text-amber-400">· Mono source (EQ separation)</span>
              )}
              {hasLoop && (
                <span className="text-[#A78BFA]">
                  · Loop {formatClock(loopStartMs!)}–{formatClock(loopEndMs!)}
                </span>
              )}
            </div>
          </div>

          {/* Center Transport Controls */}
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-[#11141C] border border-[#222634]">
            <button
              type="button"
              onClick={handleLoopToggle}
              className={`h-8 px-3 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                hasLoop || loopSelectMode
                  ? "bg-[#8B5CF6]/20 text-[#DDD6FE]"
                  : "text-[#CBD5E1] hover:text-white"
              }`}
            >
              {hasLoop ? "Clear Loop" : "Start Loop"}
            </button>

            <button
              type="button"
              disabled={!fiveStems || isSeparating}
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-white hover:bg-[#E2E8F0] text-[#0A0C12] flex items-center justify-center shadow cursor-pointer disabled:opacity-45"
              title="Play / Pause (Space)"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleResetAll}
              className="h-8 px-3 rounded-full text-[11px] font-medium text-[#CBD5E1] hover:text-white flex items-center gap-1 cursor-pointer"
              title="Reset faders to Karaoke defaults"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          {/* Right Action Buttons */}
          <div className="flex-1 flex items-center justify-end gap-2 relative">
            {onDownloadStemWav && (
              <div className="relative">
                <button
                  type="button"
                  disabled={!fiveStems || isSeparating}
                  onClick={() => setExportMenuOpen((v) => !v)}
                  className="h-9 px-3 rounded-md bg-[#141720] hover:bg-[#1E2230] border border-[#2A2F3D] text-[12px] font-medium text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Stem
                </button>
                {exportMenuOpen && (
                  <div className="absolute bottom-11 right-0 w-44 rounded-lg bg-[#171A23] border border-[#303545] shadow-xl py-1 z-40">
                    {(["leadVocals", "backingVocals", "bass", "drums", "other"] as StemId[]).map(
                      (id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setExportMenuOpen(false);
                            onDownloadStemWav(id);
                          }}
                          className="w-full px-3 py-1.5 text-left text-[11.5px] text-[#E2E8F0] hover:bg-[#232836] flex items-center justify-between cursor-pointer"
                        >
                          <span>{STEM_META[id].label}</span>
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: STEM_META[id].color }}
                          />
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={!fiveStems || isSeparating}
              onClick={handleApplyAndClose}
              className="h-9 px-4 rounded-md bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-[12.5px] font-bold flex items-center gap-1.5 shadow cursor-pointer disabled:opacity-45"
            >
              Apply Mix
            </button>
          </div>
        </div>

        {/* Bottom Scrub Bar + Master Volume */}
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono text-[#CBD5E1] w-9 text-right shrink-0">
            {formatClock(playheadMs)}
          </span>

          <div className="relative flex-1 h-4 flex items-center">
            <div className="w-full h-[3px] rounded-full bg-[#2A2F3D] overflow-hidden">
              <div
                className="h-full bg-white"
                style={{ width: `${progressRatio * 100}%` }}
              />
            </div>
            <div
              className="absolute w-3 h-3 rounded-full bg-white shadow pointer-events-none"
              style={{ left: `calc(${progressRatio * 100}% - 6px)` }}
            />
            <input
              type="range"
              min={0}
              max={effectiveDurationMs}
              step={50}
              value={playheadMs}
              onChange={(e) => seekToMs(Number(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              aria-label="Seek timeline"
            />
          </div>

          <span className="text-[11px] font-mono text-[#94A3B8] w-9 shrink-0">
            {formatClock(effectiveDurationMs)}
          </span>

          <div className="hidden sm:flex items-center gap-1.5 pl-2">
            <button
              type="button"
              onClick={() => setMasterMuted((m) => !m)}
              className="text-[#CBD5E1] hover:text-white cursor-pointer"
              title="Mute preview"
            >
              {masterMuted || masterVolume <= 0.01 ? (
                <VolumeX className="w-4 h-4 text-[#FB7185]" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1.25}
              step={0.01}
              value={masterMuted ? 0 : masterVolume}
              onChange={(e) => {
                setMasterMuted(false);
                setMasterVolume(Number(e.target.value));
              }}
              className="w-20 accent-white cursor-pointer"
              aria-label="Master volume"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
