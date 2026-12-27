import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { ExportModal } from "./components/ExportModal";
import { LeftContentPanel } from "./components/LeftContentPanel";
import { LeftToolRail } from "./components/LeftToolRail";
import { PreviewStage } from "./components/PreviewStage";
import { ProjectDashboard } from "./components/ProjectDashboard";
import { PropertiesInspector } from "./components/PropertiesInspector";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { TimelineEditor } from "./components/TimelineEditor";
import { TopBar } from "./components/TopBar";
import {
  computeWaveformPeaks,
  createDemoProject,
  encodeWavBlob,
  separateAudioStems,
} from "./lib/audioSeparation";
import { smartImportLyrics } from "./lib/lyricImport";
import {
  buildWordsForLine,
  distributeLyricsToStanzas,
  exportToLRC,
  exportToSRT,
  exportToVTT,
  flattenLines,
  formatRulerMs,
  rescaleLineWords,
  stanzasToRawText,
  uid,
} from "./lib/timeFormat";
import {
  exportKaraokeVideo,
  exportMixedWav,
  triggerDownload,
} from "./lib/videoExporter";
import {
  DEFAULT_BRANDING,
  DEFAULT_EXPORT,
  DEFAULT_MIXER,
  DEFAULT_STYLE,
  DEFAULT_TRACK_STATES,
  GENERATED_BACKDROPS,
  RESOLUTION_DIMENSIONS,
  SEPARATION_MODES,
  type BrandingSettings,
  type ExportSettings,
  type InspectorTabId,
  type LeftToolId,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
  type OverlayTextItem,
  type PreviewQuality,
  type ProjectAsset,
  type ProjectRecord,
  type ResolutionPreset,
  type SavedTemplate,
  type SelectedElementType,
  type SeparationMode,
  type SingerStylePreset,
  type TrackStates,
} from "./types/karaoke";

interface Notice {
  kind: "info" | "success" | "error";
  text: string;
}

interface SnapshotState {
  stanzas: LyricStanza[];
  style: LyricStyle;
  branding: BrandingSettings;
  overlays: OverlayTextItem[];
}

const PROJECTS_KEY = "cadence_projects_v2";
const CUSTOM_TPL_KEY = "cadence_custom_templates_v1";

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  // Dashboard vs Studio Editor view
  const [view, setView] = useState<"dashboard" | "editor">("dashboard");
  const [projects, setProjects] = useState<ProjectRecord[]>(() =>
    loadJson<ProjectRecord[]>(PROJECTS_KEY, [])
  );
  const [customTemplates, setCustomTemplates] = useState<SavedTemplate[]>(() =>
    loadJson<SavedTemplate[]>(CUSTOM_TPL_KEY, [])
  );
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectName, setProjectName] = useState("Untitled Project");
  const [projectStatus, setProjectStatus] = useState<"draft" | "exported">("draft");
  const [saveStatus, setSaveStatus] = useState<"saved" | "saving" | "unsaved">("saved");

  // Layout panels & modals
  const [activeTool, setActiveTool] = useState<LeftToolId>("lyrics");
  const [isLeftPanelOpen, setIsLeftPanelOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>("style");
  const [selectedElement, setSelectedElement] = useState<SelectedElementType>("lyrics");
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>("hd");
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [trackStates, setTrackStates] = useState<TrackStates>(DEFAULT_TRACK_STATES);

  // Project Content
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [rawLyrics, setRawLyrics] = useState("");
  const [stanzas, setStanzas] = useState<LyricStanza[]>([]);
  const [overlays, setOverlays] = useState<OverlayTextItem[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [style, setStyle] = useState<LyricStyle>(DEFAULT_STYLE);
  const [branding, setBranding] = useState<BrandingSettings>(DEFAULT_BRANDING);
  const [mixer, setMixer] = useState<MixerSettings>(DEFAULT_MIXER);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(DEFAULT_EXPORT);
  const [assets, setAssets] = useState<ProjectAsset[]>([]);

  // Undo / Redo history
  const [historyPast, setHistoryPast] = useState<SnapshotState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<SnapshotState[]>([]);
  const pushUndo = useCallback(() => {
    setHistoryPast((past) => [
      ...past.slice(-29),
      {
        stanzas: structuredClone(stanzas),
        style: structuredClone(style),
        branding: structuredClone(branding),
        overlays: structuredClone(overlays),
      },
    ]);
    setHistoryFuture([]);
    setSaveStatus("unsaved");
  }, [stanzas, style, branding, overlays]);

  // Audio state
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioFileBlob, setAudioFileBlob] = useState<{ base64: string; mimeType: string } | null>(null);
  const [audioSampleRate, setAudioSampleRate] = useState(44100);
  const [audioChannels, setAudioChannels] = useState(2);
  const [durationMs, setDurationMs] = useState(0);
  const [waveformPeaks, setWaveformPeaks] = useState<Float32Array | null>(null);
  const [separationMode, setSeparationMode] = useState<SeparationMode>("adaptive_spectral");
  const [isSeparating, setIsSeparating] = useState(false);
  const [separationProgress, setSeparationProgress] = useState(0);
  const [separationStage, setSeparationStage] = useState("");
  const [monoFallback, setMonoFallback] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isCreatingBed, setIsCreatingBed] = useState(false);
  const [bgmName, setBgmName] = useState<string | null>(null);
  const [silenceSummary, setSilenceSummary] = useState<string | null>(null);

  // AI / Export state
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState("");
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportCompleteLabel, setExportCompleteLabel] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Playback & Tap-to-Sync
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isTapSyncActive, setIsTapSyncActive] = useState(false);
  const [tapCursor, setTapCursor] = useState(0);

  // Media elements
  const [backdropImage, setBackdropImage] = useState<HTMLImageElement | null>(null);
  const [backdropVideo, setBackdropVideo] = useState<HTMLVideoElement | null>(null);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const [customBackdropName, setCustomBackdropName] = useState<string | null>(null);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  // Audio Graph Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const instBufferRef = useRef<AudioBuffer | null>(null);
  const vocalBufferRef = useRef<AudioBuffer | null>(null);
  const bgmBufferRef = useRef<AudioBuffer | null>(null);
  const stemCacheRef = useRef<Map<SeparationMode, { instrumental: AudioBuffer; vocalGuide: AudioBuffer }>>(
    new Map()
  );

  const instSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const vocalSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const instGainRef = useRef<GainNode | null>(null);
  const vocalGainRef = useRef<GainNode | null>(null);
  const bgmGainRef = useRef<GainNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const analyserLRef = useRef<AnalyserNode | null>(null);
  const analyserRRef = useRef<AnalyserNode | null>(null);
  const spectrumBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const meterBufLRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const meterBufRRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const playStartedAtCtxRef = useRef(0);
  const playStartOffsetSecRef = useRef(0);
  const currentTimeMsRef = useRef(0);
  const isPlayingRef = useRef(false);
  const exportAbortRef = useRef<AbortController | null>(null);

  const hasAudio = durationMs > 0;
  const flatLines = useMemo(() => flattenLines(stanzas), [stanzas]);
  const selectedOverlay = useMemo(
    () => overlays.find((o) => o.id === selectedOverlayId) ?? null,
    [overlays, selectedOverlayId]
  );

  const showNotice = useCallback((kind: Notice["kind"], text: string) => {
    setNotice({ kind, text });
  }, []);

  useEffect(() => {
    if (!notice || notice.kind === "error") return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  // Persist custom templates
  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_TPL_KEY, JSON.stringify(customTemplates));
    } catch {
      // ignore quota
    }
  }, [customTemplates]);

  // Load preset backdrop image
  useEffect(() => {
    if (style.backgroundType !== "preset") return;
    const match =
      GENERATED_BACKDROPS.find((b) => b.id === style.backdropId) ?? GENERATED_BACKDROPS[0];
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => setBackdropImage(img);
    img.onerror = () => setBackdropImage(null);
    img.src = match.src;
  }, [style.backgroundType, style.backdropId]);

  // Load logo image if set
  useEffect(() => {
    if (!branding.logoDataUrl) {
      setLogoImage(null);
      return;
    }
    const img = new Image();
    img.onload = () => setLogoImage(img);
    img.onerror = () => setLogoImage(null);
    img.src = branding.logoDataUrl;
  }, [branding.logoDataUrl]);

  // Save current project snapshot to localStorage
  const persistCurrentProject = useCallback(
    (statusOverride?: "draft" | "exported") => {
      if (view !== "editor") return;
      const id = activeProjectId || uid("proj");
      if (!activeProjectId) setActiveProjectId(id);
      const dims = RESOLUTION_DIMENSIONS[exportSettings.resolution];
      const safeBgType =
        style.backgroundType === "custom_image" || style.backgroundType === "custom_video"
          ? "preset"
          : style.backgroundType;
      const thumb =
        safeBgType === "preset"
          ? GENERATED_BACKDROPS.find((b) => b.id === style.backdropId)?.src
          : undefined;

      const record: ProjectRecord = {
        id,
        name: projectName || songTitle || "Untitled Project",
        songTitle,
        songArtist,
        durationMs,
        aspect: dims.aspect,
        resolution: exportSettings.resolution,
        status: statusOverride || projectStatus,
        lastModified: Date.now(),
        thumbnailSrc: thumb,
        accentColor: style.activeColor,
        rawLyrics,
        stanzas,
        overlays,
        style: { ...style, backgroundType: safeBgType },
        branding,
        mixer,
        exportSettings,
      };
      setProjects((prev) => {
        const next = [record, ...prev.filter((p) => p.id !== id)].slice(0, 30);
        try {
          localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
        return next;
      });
      setSaveStatus("saved");
    },
    [
      view,
      activeProjectId,
      projectName,
      songTitle,
      songArtist,
      durationMs,
      exportSettings,
      projectStatus,
      style,
      rawLyrics,
      stanzas,
      overlays,
      branding,
      mixer,
    ]
  );

  // Autosave debounce
  useEffect(() => {
    if (view !== "editor") return;
    setSaveStatus("saving");
    const t = setTimeout(() => persistCurrentProject(), 1200);
    return () => clearTimeout(t);
  }, [view, projectName, songTitle, songArtist, stanzas, style, branding, overlays, mixer, exportSettings]);

  // Project Dashboard CRUD
  const handleCreateProject = useCallback(
    (resolution: ResolutionPreset, tpl?: SavedTemplate) => {
      const id = uid("proj");
      const meta = RESOLUTION_DIMENSIONS[resolution];
      setActiveProjectId(id);
      setProjectName(tpl ? `${tpl.name} Project` : "Untitled Project");
      setProjectStatus("draft");
      setSongTitle("");
      setSongArtist("");
      setRawLyrics("");
      setStanzas([]);
      setOverlays([]);
      setStyle({ ...DEFAULT_STYLE, ...(tpl?.stylePatch ?? {}) });
      setBranding(DEFAULT_BRANDING);
      setMixer(DEFAULT_MIXER);
      setExportSettings({
        ...DEFAULT_EXPORT,
        resolution,
        qualityMbps: meta.recommendedMbps,
      });
      setAudioFileName(null);
      setDurationMs(0);
      setWaveformPeaks(null);
      originalBufferRef.current = null;
      instBufferRef.current = null;
      vocalBufferRef.current = null;
      bgmBufferRef.current = null;
      setBgmName(null);
      setHistoryPast([]);
      setHistoryFuture([]);
      setCurrentTimeMs(0);
      currentTimeMsRef.current = 0;
      setView("editor");
      setActiveTool("media");
    },
    []
  );

  const handleOpenProject = useCallback((proj: ProjectRecord) => {
    setActiveProjectId(proj.id);
    setProjectName(proj.name);
    setProjectStatus(proj.status);
    setSongTitle(proj.songTitle);
    setSongArtist(proj.songArtist);
    setRawLyrics(proj.rawLyrics);
    setStanzas(proj.stanzas || []);
    setOverlays(proj.overlays || []);
    setStyle({
      ...DEFAULT_STYLE,
      ...proj.style,
      singerPresets: {
        male: { ...DEFAULT_STYLE.singerPresets.male, ...(proj.style?.singerPresets?.male ?? {}) },
        female: { ...DEFAULT_STYLE.singerPresets.female, ...(proj.style?.singerPresets?.female ?? {}) },
        duet: { ...DEFAULT_STYLE.singerPresets.duet, ...(proj.style?.singerPresets?.duet ?? {}) },
      },
    });
    setBranding({ ...DEFAULT_BRANDING, ...(proj.branding ?? {}) });
    setMixer({ ...DEFAULT_MIXER, ...(proj.mixer ?? {}) });
    setExportSettings({ ...DEFAULT_EXPORT, ...(proj.exportSettings ?? {}) });
    setAudioFileName(null);
    setDurationMs(proj.durationMs || 0);
    setWaveformPeaks(null);
    originalBufferRef.current = null;
    instBufferRef.current = null;
    vocalBufferRef.current = null;
    setHistoryPast([]);
    setHistoryFuture([]);
    setCurrentTimeMs(0);
    currentTimeMsRef.current = 0;
    setView("editor");
    showNotice("info", "Project opened. Re-attach your audio file to preview & export sound.");
  }, [showNotice]);

  const handleDuplicateProject = useCallback((id: string) => {
    setProjects((prev) => {
      const target = prev.find((p) => p.id === id);
      if (!target) return prev;
      const copy: ProjectRecord = {
        ...structuredClone(target),
        id: uid("proj"),
        name: `${target.name} (Copy)`,
        lastModified: Date.now(),
      };
      const next = [copy, ...prev];
      try {
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleRenameProject = useCallback((id: string, name: string) => {
    setProjects((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, name, lastModified: Date.now() } : p));
      try {
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleDeleteProject = useCallback((id: string) => {
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  // Audio Graph Setup
  const ensureAudioGraph = useCallback(() => {
    if (audioCtxRef.current) return audioCtxRef.current;
    const ctx = new AudioContext();
    const master = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;

    const splitter = ctx.createChannelSplitter(2);
    const aL = ctx.createAnalyser();
    const aR = ctx.createAnalyser();
    aL.fftSize = 256;
    aR.fftSize = 256;

    master.connect(analyser);
    analyser.connect(ctx.destination);
    analyser.connect(splitter);
    splitter.connect(aL, 0);
    splitter.connect(aR, 1);

    const instGain = ctx.createGain();
    const vocalGain = ctx.createGain();
    const bgmGain = ctx.createGain();
    instGain.connect(master);
    vocalGain.connect(master);
    bgmGain.connect(master);

    audioCtxRef.current = ctx;
    masterGainRef.current = master;
    instGainRef.current = instGain;
    vocalGainRef.current = vocalGain;
    bgmGainRef.current = bgmGain;
    analyserRef.current = analyser;
    analyserLRef.current = aL;
    analyserRRef.current = aR;
    spectrumBufRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    meterBufLRef.current = new Float32Array(new ArrayBuffer(aL.frequencyBinCount * 4));
    meterBufRRef.current = new Float32Array(new ArrayBuffer(aR.frequencyBinCount * 4));
    return ctx;
  }, []);

  // Live gain updates
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    const audioOn = trackStates.audio.visible;
    const bgmOn = trackStates.bgm.visible;
    instGainRef.current?.gain.setTargetAtTime(
      !audioOn || mixer.instrumentalMuted || mixer.vocalSolo ? 0 : mixer.instrumentalVolume,
      now,
      0.015
    );
    vocalGainRef.current?.gain.setTargetAtTime(
      !audioOn ? 0 : mixer.vocalSolo ? 1.0 : mixer.guideVocalPercent / 100,
      now,
      0.015
    );
    bgmGainRef.current?.gain.setTargetAtTime(
      !bgmOn || mixer.bgmMuted || mixer.vocalSolo ? 0 : mixer.bgmVolume,
      now,
      0.02
    );
    masterGainRef.current?.gain.setTargetAtTime(mixer.masterVolume, now, 0.015);

    if (instSourceRef.current) instSourceRef.current.playbackRate.value = mixer.playbackRate;
    if (vocalSourceRef.current) vocalSourceRef.current.playbackRate.value = mixer.playbackRate;
  }, [mixer, trackStates.audio.visible, trackStates.bgm.visible]);

  const stopActiveSources = useCallback(() => {
    for (const ref of [instSourceRef, vocalSourceRef, bgmSourceRef]) {
      if (ref.current) {
        try {
          ref.current.stop();
          ref.current.disconnect();
        } catch {
          // ignore
        }
        ref.current = null;
      }
    }
    if (backdropVideo) backdropVideo.pause();
  }, [backdropVideo]);

  const startPlaybackFrom = useCallback(
    (startMs: number) => {
      const inst = instBufferRef.current;
      const vocal = vocalBufferRef.current;
      if (!inst || !vocal) return;

      const ctx = ensureAudioGraph();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      stopActiveSources();

      const offsetSec = Math.max(0, Math.min(inst.duration - 0.05, startMs / 1000));
      const startAt = ctx.currentTime + 0.01;

      const instSrc = ctx.createBufferSource();
      instSrc.buffer = inst;
      instSrc.playbackRate.value = mixer.playbackRate;
      instSrc.connect(instGainRef.current!);

      const vocSrc = ctx.createBufferSource();
      vocSrc.buffer = vocal;
      vocSrc.playbackRate.value = mixer.playbackRate;
      vocSrc.connect(vocalGainRef.current!);

      instSrc.start(startAt, offsetSec);
      vocSrc.start(startAt, offsetSec);
      instSourceRef.current = instSrc;
      vocalSourceRef.current = vocSrc;

      if (bgmBufferRef.current) {
        const bgmStartSec = Math.max(0, mixer.bgmOffsetMs / 1000);
        const bgmSrc = ctx.createBufferSource();
        bgmSrc.buffer = bgmBufferRef.current;
        bgmSrc.loop = mixer.bgmLoop;
        bgmSrc.connect(bgmGainRef.current!);
        if (offsetSec >= bgmStartSec) {
          const intoBgm = mixer.bgmLoop
            ? (offsetSec - bgmStartSec) % bgmBufferRef.current.duration
            : offsetSec - bgmStartSec;
          if (mixer.bgmLoop || intoBgm < bgmBufferRef.current.duration) {
            bgmSrc.start(startAt, intoBgm);
          }
        } else {
          bgmSrc.start(startAt + (bgmStartSec - offsetSec), 0);
        }
        bgmSourceRef.current = bgmSrc;
      }

      if (backdropVideo && style.backgroundType === "custom_video") {
        try {
          backdropVideo.currentTime = offsetSec % Math.max(1, backdropVideo.duration || 1);
          backdropVideo.play().catch(() => {});
        } catch {
          // ignore
        }
      }

      playStartedAtCtxRef.current = startAt;
      playStartOffsetSecRef.current = offsetSec;
      isPlayingRef.current = true;
      setIsPlaying(true);
    },
    [ensureAudioGraph, stopActiveSources, mixer.bgmOffsetMs, mixer.bgmLoop, mixer.playbackRate, backdropVideo, style.backgroundType]
  );

  const pausePlayback = useCallback(() => {
    stopActiveSources();
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, [stopActiveSources]);

  const handleTogglePlay = useCallback(() => {
    if (!instBufferRef.current) {
      showNotice("info", "Upload an audio file or load the demo track to preview playback.");
      return;
    }
    if (isPlayingRef.current) {
      pausePlayback();
    } else {
      const start = currentTimeMsRef.current >= durationMs - 80 ? 0 : currentTimeMsRef.current;
      startPlaybackFrom(start);
    }
  }, [durationMs, pausePlayback, startPlaybackFrom, showNotice]);

  const handleSeekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(durationMs || 60000, Math.round(ms)));
      currentTimeMsRef.current = clamped;
      setCurrentTimeMs(clamped);
      if (isPlayingRef.current) {
        startPlaybackFrom(clamped);
      } else if (backdropVideo && style.backgroundType === "custom_video") {
        try {
          backdropVideo.currentTime = (clamped / 1000) % Math.max(1, backdropVideo.duration || 1);
        } catch {
          // ignore
        }
      }
    },
    [durationMs, startPlaybackFrom, backdropVideo, style.backgroundType]
  );

  // Sync playback clock bound to AudioContext.currentTime
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (isPlayingRef.current && audioCtxRef.current) {
        const elapsedSec =
          (audioCtxRef.current.currentTime - playStartedAtCtxRef.current) * mixer.playbackRate;
        const posMs = Math.max(0, (playStartOffsetSecRef.current + elapsedSec) * 1000);
        if (posMs >= durationMs && durationMs > 0) {
          currentTimeMsRef.current = durationMs;
          setCurrentTimeMs(durationMs);
          pausePlayback();
        } else {
          currentTimeMsRef.current = posMs;
          setCurrentTimeMs(posMs);
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [durationMs, pausePlayback, mixer.playbackRate]);

  // Vocal Separation
  const runSeparation = useCallback(
    async (mode: SeparationMode, forceSource?: AudioBuffer) => {
      const src = forceSource ?? originalBufferRef.current;
      if (!src) return;
      const wasPlaying = isPlayingRef.current;
      const resumeMs = currentTimeMsRef.current;
      if (wasPlaying) pausePlayback();

      const cached = !forceSource ? stemCacheRef.current.get(mode) : undefined;
      if (cached) {
        instBufferRef.current = cached.instrumental;
        vocalBufferRef.current = cached.vocalGuide;
        setSeparationMode(mode);
        if (wasPlaying) startPlaybackFrom(resumeMs);
        return;
      }

      setIsSeparating(true);
      setSeparationProgress(4);
      setSeparationStage("Initializing separation...");
      setSeparationMode(mode);
      try {
        const result = await separateAudioStems(src, mode, (pct, stage) => {
          setSeparationProgress(pct);
          setSeparationStage(stage);
        });
        stemCacheRef.current.set(mode, {
          instrumental: result.instrumental,
          vocalGuide: result.vocalGuide,
        });
        instBufferRef.current = result.instrumental;
        vocalBufferRef.current = result.vocalGuide;
        setMonoFallback(result.monoFallback);
        if (wasPlaying) startPlaybackFrom(resumeMs);
        showNotice("success", `Instrumental ready (${SEPARATION_MODES.find((m) => m.id === mode)?.name}).`);
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Audio separation failed.");
      } finally {
        setIsSeparating(false);
      }
    },
    [pausePlayback, startPlaybackFrom, showNotice]
  );

  const handleAudioFileSelected = useCallback(
    async (file: File) => {
      setIsLoadingAudio(true);
      pausePlayback();
      try {
        const rawBytes = await file.arrayBuffer();
        const ctx = ensureAudioGraph();
        const decoded = await ctx.decodeAudioData(rawBytes.slice(0));
        originalBufferRef.current = decoded;
        stemCacheRef.current.clear();
        setAudioFileName(file.name);
        setAudioSampleRate(decoded.sampleRate);
        setAudioChannels(decoded.numberOfChannels);
        const dur = Math.round(decoded.duration * 1000);
        setDurationMs(dur);
        setWaveformPeaks(computeWaveformPeaks(decoded, 1600));
        setMixer((prev) => ({ ...prev, trimStartMs: 0, trimEndMs: dur }));
        setAssets((prev) => [
          {
            id: uid("asset"),
            name: file.name,
            kind: "audio",
            url: "",
            sizeBytes: file.size,
            addedAt: Date.now(),
          },
          ...prev,
        ]);
        currentTimeMsRef.current = 0;
        setCurrentTimeMs(0);

        const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
        if (!songTitle) setSongTitle(cleanName || "Untitled Track");
        if (projectName === "Untitled Project") setProjectName(cleanName || "Untitled Project");

        if (file.size <= 20 * 1024 * 1024) {
          setAudioFileBlob({
            base64: arrayBufferToBase64(rawBytes),
            mimeType: file.type || "audio/mp3",
          });
        } else {
          setAudioFileBlob(null);
          showNotice("info", "Track loaded (>20 MB exceeds AI sync limit; manual sync ready).");
        }
        await runSeparation(separationMode, decoded);
      } catch {
        showNotice("error", "Could not decode this audio file. Please upload a valid MP3, WAV, or M4A.");
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [ensureAudioGraph, pausePlayback, runSeparation, separationMode, songTitle, projectName, showNotice]
  );

  const handleLoadDemo = useCallback(
    async (resolution?: ResolutionPreset) => {
      if (resolution) {
        setExportSettings((prev) => ({
          ...prev,
          resolution,
          qualityMbps: RESOLUTION_DIMENSIONS[resolution].recommendedMbps,
        }));
      }
      setView("editor");
      setIsLoadingAudio(true);
      pausePlayback();
      try {
        const demo = await createDemoProject();
        originalBufferRef.current = demo.audioBuffer;
        stemCacheRef.current.clear();
        const dur = Math.round(demo.audioBuffer.duration * 1000);
        setActiveProjectId(uid("proj"));
        setProjectName(demo.title);
        setAudioFileName("amber-light-demo.wav");
        setAudioSampleRate(demo.audioBuffer.sampleRate);
        setAudioChannels(demo.audioBuffer.numberOfChannels);
        setDurationMs(dur);
        setWaveformPeaks(computeWaveformPeaks(demo.audioBuffer, 1400));
        setSongTitle(demo.title);
        setSongArtist(demo.artist);
        setStanzas(demo.stanzas.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, timingPrecision: "word" as const })) })));
        setRawLyrics(stanzasToRawText(demo.stanzas));
        setSelectedLineId(demo.stanzas[0]?.lines[0]?.id ?? null);
        setMixer((prev) => ({ ...prev, trimStartMs: 0, trimEndMs: dur }));
        currentTimeMsRef.current = 0;
        setCurrentTimeMs(0);

        const wavBlob = encodeWavBlob(demo.audioBuffer);
        const wavBytes = await wavBlob.arrayBuffer();
        setAudioFileBlob({ base64: arrayBufferToBase64(wavBytes), mimeType: "audio/wav" });
        await runSeparation("adaptive_spectral", demo.audioBuffer);
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Failed to load demo track.");
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [pausePlayback, runSeparation, showNotice]
  );

  // Audio Normalization & Silence Detection (real PCM analysis)
  const handleNormalizeAudio = useCallback(() => {
    const buf = instBufferRef.current;
    if (!buf) return;
    let peak = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < data.length; i += 4) {
        const a = Math.abs(data[i]);
        if (a > peak) peak = a;
      }
    }
    if (peak <= 0.001) return;
    const gain = Math.min(1.5, Math.max(0.4, 0.94 / peak));
    setMixer((prev) => ({ ...prev, instrumentalVolume: Number(gain.toFixed(2)) }));
    showNotice("success", `Normalized instrumental level to ${Math.round(gain * 100)}% (-0.5 dB peak target).`);
  }, [showNotice]);

  const handleDetectSilence = useCallback(() => {
    const buf = originalBufferRef.current;
    if (!buf) return;
    const data = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const windowSize = Math.floor(sr * 0.1);
    const gaps: Array<[number, number]> = [];
    let start = -1;
    for (let i = 0; i < data.length; i += windowSize) {
      let sum = 0;
      const end = Math.min(data.length, i + windowSize);
      for (let j = i; j < end; j++) sum += data[j] * data[j];
      const rms = Math.sqrt(sum / Math.max(1, end - i));
      const sec = i / sr;
      if (rms < 0.015) {
        if (start < 0) start = sec;
      } else if (start >= 0) {
        if (sec - start >= 2.0) gaps.push([start, sec]);
        start = -1;
      }
    }
    if (gaps.length === 0) {
      setSilenceSummary("No quiet gaps >2.0s detected.");
    } else {
      const first = gaps[0];
      setSilenceSummary(
        `${gaps.length} quiet gap(s): first at ${formatRulerMs(first[0] * 1000)}–${formatRulerMs(first[1] * 1000)}`
      );
    }
  }, []);

  // BGM & Bed Creator
  const handleUploadBgmFile = useCallback(
    async (file: File) => {
      try {
        const bytes = await file.arrayBuffer();
        const ctx = ensureAudioGraph();
        const decoded = await ctx.decodeAudioData(bytes);
        bgmBufferRef.current = decoded;
        setBgmName(file.name);
        if (isPlayingRef.current) startPlaybackFrom(currentTimeMsRef.current);
        showNotice("success", `Background music "${file.name}" loaded.`);
      } catch {
        showNotice("error", "Could not decode background music file.");
      }
    },
    [ensureAudioGraph, startPlaybackFrom, showNotice]
  );

  const handleCreateBedFromMp3 = useCallback(
    async (mode: SeparationMode) => {
      const src = originalBufferRef.current;
      if (!src) return;
      setIsCreatingBed(true);
      setSeparationProgress(4);
      setSeparationStage("Creating vocal-removed bed...");
      try {
        const cached = stemCacheRef.current.get(mode);
        let bedBuffer: AudioBuffer;
        if (cached) {
          bedBuffer = cached.instrumental;
          setSeparationProgress(100);
        } else {
          const result = await separateAudioStems(src, mode, (pct, stage) => {
            setSeparationProgress(pct);
            setSeparationStage(stage);
          });
          stemCacheRef.current.set(mode, {
            instrumental: result.instrumental,
            vocalGuide: result.vocalGuide,
          });
          bedBuffer = result.instrumental;
        }
        bgmBufferRef.current = bedBuffer;
        const base = (songTitle || "track").replace(/[^a-zA-Z0-9_-]+/g, "-").toLowerCase();
        setBgmName(`${base}-bed-${mode}.wav`);
        setMixer((prev) => ({
          ...prev,
          bgmMuted: false,
          bgmOffsetMs: 0,
          bgmVolume: Math.max(prev.bgmVolume, 0.4),
        }));
        showNotice("success", "Vocal-removed bed created and loaded into Bed track.");
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Could not create bed track.");
      } finally {
        setIsCreatingBed(false);
      }
    },
    [songTitle, showNotice]
  );

  const handleDownloadBedWav = useCallback(() => {
    if (!bgmBufferRef.current) return;
    triggerDownload(encodeWavBlob(bgmBufferRef.current), bgmName || "bed-track.wav");
  }, [bgmName]);

  // Custom Backdrop / Logo Upload
  const handleUploadCustomBackdrop = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    setCustomBackdropName(file.name);
    setAssets((prev) => [
      {
        id: uid("asset"),
        name: file.name,
        kind: file.type.startsWith("video/") ? "video" : "image",
        url,
        sizeBytes: file.size,
        addedAt: Date.now(),
      },
      ...prev,
    ]);
    if (file.type.startsWith("video/")) {
      const vid = document.createElement("video");
      vid.src = url;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      vid.onloadeddata = () => {
        setBackdropVideo(vid);
        setStyle((prev) => ({ ...prev, backgroundType: "custom_video" }));
      };
    } else {
      const img = new Image();
      img.onload = () => {
        setBackdropImage(img);
        setStyle((prev) => ({ ...prev, backgroundType: "custom_image" }));
      };
      img.src = url;
    }
  }, []);

  const handleUploadLogoFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setBranding((prev) => ({ ...prev, logoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  }, []);

  // Lyrics Import & AI Sync
  const handleImportLyricsFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      const { stanzas: parsed, format } = smartImportLyrics(text, file.name, durationMs);
      if (parsed.length === 0) {
        showNotice("error", "No valid lyric lines found in that file.");
        return;
      }
      pushUndo();
      setStanzas(parsed);
      setRawLyrics(stanzasToRawText(parsed));
      setSelectedLineId(parsed[0]?.lines[0]?.id ?? null);
      const hasWordTags = parsed.some((s) => s.lines.some((l) => l.timingPrecision === "word"));
      showNotice(
        "success",
        `Imported ${format.toUpperCase()} (${hasWordTags ? "word-level timing preserved" : "line-level timing"}).`
      );
    },
    [durationMs, pushUndo, showNotice]
  );

  const handleAiTranscribe = useCallback(async () => {
    if (!audioFileBlob) {
      showNotice("error", "Upload an audio track under 20 MB to transcribe.");
      return;
    }
    setIsTranscribing(true);
    try {
      const resp = await fetch("/api/transcribe-lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64: audioFileBlob.base64,
          mimeType: audioFileBlob.mimeType,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "Transcription failed.");
      setRawLyrics(data.lyrics);
      showNotice("success", "Lyrics transcribed. Click AI Sync Lyrics to align timing.");
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setIsTranscribing(false);
    }
  }, [audioFileBlob, showNotice]);

  const handleAiSyncLyrics = useCallback(async () => {
    if (!audioFileBlob) {
      showNotice("error", "Upload an audio track under 20 MB for AI sync.");
      return;
    }
    if (!rawLyrics.trim()) return;
    setIsSyncing(true);
    try {
      const resp = await fetch("/api/sync-lyrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64: audioFileBlob.base64,
          mimeType: audioFileBlob.mimeType,
          lyrics: rawLyrics,
          durationMs,
          songTitle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "AI sync failed.");
      pushUndo();
      const mapped: LyricStanza[] = data.stanzas.map(
        (s: {
          label: string;
          lines: Array<{
            text: string;
            startMs: number;
            endMs: number;
            words?: Array<{ text: string; startMs: number; endMs: number }>;
          }>;
        }) => ({
          id: uid("stanza"),
          label: s.label,
          singerRole: "duet",
          lines: s.lines.map((l) => {
            const hasWords = Array.isArray(l.words) && l.words.length > 0;
            return {
              id: uid("line"),
              text: l.text,
              startMs: l.startMs,
              endMs: l.endMs,
              words: hasWords ? l.words! : buildWordsForLine(l.text, l.startMs, l.endMs),
              timingPrecision: hasWords ? "word" : "line",
            };
          }),
        })
      );
      setStanzas(mapped);
      setSelectedLineId(mapped[0]?.lines[0]?.id ?? null);
      showNotice("success", "Lyrics synchronized with AI timing.");
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "AI sync failed.");
    } finally {
      setIsSyncing(false);
    }
  }, [audioFileBlob, rawLyrics, durationMs, songTitle, pushUndo, showNotice]);

  // Lyric Line Editing Helpers
  const handleAutoDistribute = useCallback(() => {
    const next = distributeLyricsToStanzas(rawLyrics, durationMs || 180000).map((s) => ({
      ...s,
      singerRole: "duet" as const,
      lines: s.lines.map((l) => ({ ...l, timingPrecision: "line" as const })),
    }));
    if (next.length === 0) return;
    pushUndo();
    setStanzas(next);
    setSelectedLineId(next[0]?.lines[0]?.id ?? null);
    showNotice("info", "Lyrics spaced evenly across the track (line-level estimate).");
  }, [rawLyrics, durationMs, pushUndo, showNotice]);

  const handleUpdateLineTiming = useCallback((lineId: string, startMs: number, endMs: number) => {
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) => (l.id === lineId ? rescaleLineWords(l, startMs, endMs) : l)),
      }))
    );
  }, []);

  const handleSplitLine = useCallback(
    (lineId: string) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => {
          const idx = s.lines.findIndex((l) => l.id === lineId);
          if (idx < 0) return s;
          const line = s.lines[idx];
          const words = line.text.trim().split(/\s+/);
          if (words.length < 2) return s;
          const mid = Math.ceil(words.length / 2);
          const midMs = Math.round((line.startMs + line.endMs) / 2);
          const textA = words.slice(0, mid).join(" ");
          const textB = words.slice(mid).join(" ");
          const lineA = {
            ...line,
            text: textA,
            endMs: midMs - 40,
            words: buildWordsForLine(textA, line.startMs, midMs - 40),
          };
          const lineB = {
            id: uid("line"),
            text: textB,
            startMs: midMs + 40,
            endMs: line.endMs,
            words: buildWordsForLine(textB, midMs + 40, line.endMs),
            timingPrecision: line.timingPrecision,
          };
          const copy = [...s.lines];
          copy.splice(idx, 1, lineA, lineB);
          return { ...s, lines: copy };
        })
      );
    },
    [pushUndo]
  );

  const handleMergeLineWithNext = useCallback(
    (lineId: string) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => {
          const idx = s.lines.findIndex((l) => l.id === lineId);
          if (idx < 0 || idx >= s.lines.length - 1) return s;
          const a = s.lines[idx];
          const b = s.lines[idx + 1];
          const text = `${a.text} ${b.text}`.trim();
          const merged = {
            ...a,
            text,
            endMs: b.endMs,
            words: buildWordsForLine(text, a.startMs, b.endMs),
          };
          const copy = [...s.lines];
          copy.splice(idx, 2, merged);
          return { ...s, lines: copy };
        })
      );
    },
    [pushUndo]
  );

  const handleGlobalOffsetMs = useCallback(
    (offsetMs: number) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            const ns = Math.max(0, l.startMs + offsetMs);
            const ne = Math.max(ns + 250, l.endMs + offsetMs);
            return rescaleLineWords(l, ns, ne);
          }),
        }))
      );
    },
    [pushUndo]
  );

  const handleDuplicateSelectedLine = useCallback(() => {
    if (!selectedLineId) return;
    pushUndo();
    setStanzas((prev) =>
      prev.map((s) => {
        const idx = s.lines.findIndex((l) => l.id === selectedLineId);
        if (idx < 0) return s;
        const src = s.lines[idx];
        const dur = src.endMs - src.startMs;
        const ns = Math.min(durationMs || src.endMs + dur, src.endMs + 150);
        const dup = {
          ...src,
          id: uid("line"),
          startMs: ns,
          endMs: ns + dur,
          words: buildWordsForLine(src.text, ns, ns + dur),
        };
        const copy = [...s.lines];
        copy.splice(idx + 1, 0, dup);
        setSelectedLineId(dup.id);
        return { ...s, lines: copy };
      })
    );
  }, [selectedLineId, durationMs, pushUndo]);

  const handleDeleteLine = useCallback(
    (lineId: string) => {
      pushUndo();
      setStanzas((prev) =>
        prev
          .map((s) => ({ ...s, lines: s.lines.filter((l) => l.id !== lineId) }))
          .filter((s) => s.lines.length > 0)
      );
      setSelectedLineId((c) => (c === lineId ? null : c));
    },
    [pushUndo]
  );

  // Overlays
  const handleAddOverlay = useCallback(() => {
    pushUndo();
    const id = uid("ov");
    const ov: OverlayTextItem = {
      id,
      text: "New Text Overlay",
      xPercent: 50,
      yPercent: 18,
      startMs: Math.round(currentTimeMsRef.current),
      endMs: Math.min(durationMs || 180000, Math.round(currentTimeMsRef.current) + 5000),
      fontFamily: "Outfit",
      fontSize: 36,
      fontWeight: 700,
      color: "#F8FAFC",
      opacity: 1,
      backgroundBox: true,
      boxColor: "rgba(13,15,21,0.75)",
    };
    setOverlays((prev) => [...prev, ov]);
    setSelectedOverlayId(id);
    setSelectedElement("overlay");
  }, [durationMs, pushUndo]);

  // Undo / Redo Execution
  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const last = past[past.length - 1];
      setHistoryFuture((f) => [
        {
          stanzas: structuredClone(stanzas),
          style: structuredClone(style),
          branding: structuredClone(branding),
          overlays: structuredClone(overlays),
        },
        ...f.slice(0, 29),
      ]);
      setStanzas(last.stanzas);
      setStyle(last.style);
      setBranding(last.branding);
      setOverlays(last.overlays);
      return past.slice(0, -1);
    });
  }, [stanzas, style, branding, overlays]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setHistoryPast((p) => [
        ...p.slice(-29),
        {
          stanzas: structuredClone(stanzas),
          style: structuredClone(style),
          branding: structuredClone(branding),
          overlays: structuredClone(overlays),
        },
      ]);
      setStanzas(next.stanzas);
      setStyle(next.style);
      setBranding(next.branding);
      setOverlays(next.overlays);
      return future.slice(1);
    });
  }, [stanzas, style, branding, overlays]);

  // Tap-to-Sync
  const handleToggleTapSync = useCallback(() => {
    if (isTapSyncActive) setIsTapSyncActive(false);
    else {
      setTapCursor(0);
      setIsTapSyncActive(true);
      if (!isPlayingRef.current && instBufferRef.current) startPlaybackFrom(0);
    }
  }, [isTapSyncActive, startPlaybackFrom]);

  const handleTapStamp = useCallback(() => {
    if (!isTapSyncActive || tapCursor >= flatLines.length) return;
    const nowMs = Math.round(currentTimeMsRef.current);
    const target = flatLines[tapCursor];
    const prevLine = tapCursor > 0 ? flatLines[tapCursor - 1] : null;
    const estEnd = Math.min(durationMs || nowMs + 3000, nowMs + 3200);
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) => {
          if (prevLine && l.id === prevLine.id && nowMs > l.startMs + 250) {
            return rescaleLineWords(l, l.startMs, Math.max(l.startMs + 250, nowMs - 80));
          }
          if (l.id === target.id) {
            return rescaleLineWords(l, nowMs, Math.max(nowMs + 400, estEnd));
          }
          return l;
        }),
      }))
    );
    setSelectedLineId(target.id);
    if (tapCursor + 1 >= flatLines.length) {
      setIsTapSyncActive(false);
      showNotice("success", "Tap-to-Sync complete. Adjust edges precisely on the timeline.");
    } else {
      setTapCursor((c) => c + 1);
    }
  }, [isTapSyncActive, tapCursor, flatLines, durationMs, showNotice]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        setShortcutsOpen(false);
        setExportModalOpen(false);
        setIsTapSyncActive(false);
        return;
      }
      if (view !== "editor") return;

      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        persistCurrentProject();
        showNotice("success", "Project saved.");
        return;
      }
      if (mod && e.key.toLowerCase() === "e") {
        e.preventDefault();
        setExportModalOpen(true);
        return;
      }
      if (inInput) return;

      if (mod && e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        handleUndo();
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleDuplicateSelectedLine();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedElement === "overlay" && selectedOverlayId) {
          pushUndo();
          setOverlays((prev) => prev.filter((o) => o.id !== selectedOverlayId));
          setSelectedOverlayId(null);
        } else if (selectedLineId) {
          handleDeleteLine(selectedLineId);
        }
      } else if (e.code === "Space") {
        e.preventDefault();
        handleTogglePlay();
      } else if ((e.key === "s" || e.key === "S") && isTapSyncActive) {
        e.preventDefault();
        handleTapStamp();
      } else if (e.code === "ArrowLeft" && hasAudio) {
        e.preventDefault();
        handleSeekMs(currentTimeMsRef.current - (e.shiftKey ? 50 : 500));
      } else if (e.code === "ArrowRight" && hasAudio) {
        e.preventDefault();
        handleSeekMs(currentTimeMsRef.current + (e.shiftKey ? 50 : 500));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    view,
    hasAudio,
    isTapSyncActive,
    selectedElement,
    selectedOverlayId,
    selectedLineId,
    persistCurrentProject,
    showNotice,
    handleUndo,
    handleRedo,
    handleDuplicateSelectedLine,
    handleDeleteLine,
    handleTogglePlay,
    handleTapStamp,
    handleSeekMs,
    pushUndo,
  ]);

  // Live FFT spectrum reader
  const getSpectrumData = useCallback(() => {
    const a = analyserRef.current;
    const spec = spectrumBufRef.current;
    const aL = analyserLRef.current;
    const aR = analyserRRef.current;
    const bL = meterBufLRef.current;
    const bR = meterBufRRef.current;
    if (!isPlayingRef.current || !a || !spec) {
      return { data: null, levelL: 0, levelR: 0, energy: 0 };
    }
    a.getByteFrequencyData(spec);
    let energy = 0;
    for (let i = 0; i < 16; i++) energy += spec[i];
    energy /= 16 * 255;

    let levelL = 0;
    let levelR = 0;
    if (aL && bL) {
      aL.getFloatTimeDomainData(bL);
      let s = 0;
      for (let i = 0; i < bL.length; i++) s += bL[i] * bL[i];
      levelL = Math.min(1, Math.sqrt(s / bL.length) * 2.6);
    }
    if (aR && bR) {
      aR.getFloatTimeDomainData(bR);
      let s = 0;
      for (let i = 0; i < bR.length; i++) s += bR[i] * bR[i];
      levelR = Math.min(1, Math.sqrt(s / bR.length) * 2.6);
    }
    return { data: spec, levelL, levelR, energy };
  }, []);

  // Video & Stem Exports
  const handleStartExport = useCallback(async () => {
    if (!instBufferRef.current || !vocalBufferRef.current) return;
    pausePlayback();
    setExportError(null);
    setExportCompleteLabel(null);
    setIsExporting(true);
    setExportProgress(0);
    setExportStage("Preparing render...");

    const controller = new AbortController();
    exportAbortRef.current = controller;
    try {
      const result = await exportKaraokeVideo({
        instrumentalBuffer: instBufferRef.current,
        vocalGuideBuffer: vocalBufferRef.current,
        bgmBuffer: bgmBufferRef.current,
        stanzas,
        style,
        mixer,
        exportSettings,
        songTitle,
        songArtist,
        backdropImage,
        backdropVideo,
        logoImage,
        branding,
        overlays,
        trackStates,
        onProgress: (pct, stage) => {
          setExportProgress(pct);
          setExportStage(stage);
        },
        signal: controller.signal,
      });
      const slug = (exportSettings.filename || songTitle || "cadence-karaoke")
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-");
      triggerDownload(result.blob, `${slug}.${result.extension}`);
      setProjectStatus("exported");
      persistCurrentProject("exported");
      setExportCompleteLabel(`Exported ${slug}.${result.extension} (${(result.blob.size / 1024 / 1024).toFixed(1)} MB)`);
    } catch (err) {
      if (err instanceof Error && err.message === "Export cancelled.") {
        setExportError("Export cancelled.");
      } else {
        setExportError(err instanceof Error ? err.message : "Export failed.");
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  }, [
    pausePlayback,
    stanzas,
    style,
    mixer,
    exportSettings,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    logoImage,
    branding,
    overlays,
    trackStates,
    persistCurrentProject,
  ]);

  const handleDownloadStemWav = useCallback(
    async (which: "instrumental" | "vocal" | "mixed") => {
      if (!instBufferRef.current || !vocalBufferRef.current) return;
      const slug = (exportSettings.filename || songTitle || "cadence").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      if (which === "instrumental") triggerDownload(encodeWavBlob(instBufferRef.current), `${slug}-instrumental.wav`);
      else if (which === "vocal") triggerDownload(encodeWavBlob(vocalBufferRef.current), `${slug}-guide-vocal.wav`);
      else {
        const blob = await exportMixedWav(instBufferRef.current, vocalBufferRef.current, bgmBufferRef.current, mixer, trackStates);
        triggerDownload(blob, `${slug}-master-mix.wav`);
      }
    },
    [exportSettings.filename, songTitle, mixer, trackStates]
  );

  const handleDownloadSubtitles = useCallback(
    (fmt: "srt" | "vtt" | "lrc") => {
      const slug = (exportSettings.filename || songTitle || "cadence").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      const content = fmt === "srt" ? exportToSRT(stanzas) : fmt === "vtt" ? exportToVTT(stanzas) : exportToLRC(stanzas, songTitle);
      triggerDownload(new Blob([content], { type: "text/plain;charset=utf-8" }), `${slug}.${fmt}`);
    },
    [stanzas, songTitle, exportSettings.filename]
  );

  // Dashboard View
  if (view === "dashboard") {
    return (
      <ProjectDashboard
        projects={projects}
        customTemplates={customTemplates}
        onCreateProject={handleCreateProject}
        onOpenProject={handleOpenProject}
        onDuplicateProject={handleDuplicateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
        onLoadDemo={handleLoadDemo}
      />
    );
  }

  // 6-Region Karaoke Video Studio Workspace
  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0D0F15] text-[#F8FAFC]">
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleAudioFileSelected(f);
          e.target.value = "";
        }}
      />

      {/* A. Top Toolbar */}
      <TopBar
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onBackToProjects={() => {
          pausePlayback();
          persistCurrentProject();
          setView("dashboard");
        }}
        saveStatus={saveStatus}
        onSaveNow={() => {
          persistCurrentProject();
          showNotice("success", "Project saved locally.");
        }}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        resolution={exportSettings.resolution}
        onResolutionChange={(res) =>
          setExportSettings((prev) => ({
            ...prev,
            resolution: res,
            qualityMbps: RESOLUTION_DIMENSIONS[res].recommendedMbps,
          }))
        }
        previewQuality={previewQuality}
        onPreviewQualityChange={setPreviewQuality}
        onFullscreenPreview={() => stageContainerRef.current?.requestFullscreen?.().catch(() => {})}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onExportClick={() => setExportModalOpen(true)}
        isExporting={isExporting}
      />

      {/* Non-blocking Toast */}
      {notice && (
        <div
          role="status"
          className={`fixed top-14 left-1/2 -translate-x-1/2 z-50 max-w-md w-[calc(100%-2rem)] flex items-center gap-2 px-3 py-2 rounded-md border text-xs shadow-xl ${
            notice.kind === "error"
              ? "bg-[#2A1219] border-[#FB7185]/60 text-[#FDA4AF]"
              : notice.kind === "success"
              ? "bg-[#10261F] border-[#34D399]/60 text-[#6EE7B7]"
              : "bg-[#222632] border-[#303442] text-[#F8FAFC]"
          }`}
        >
          {notice.kind === "error" ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Middle Row: B (Left Rail) + C (Left Panel) + D (Preview) + E (Right Inspector) */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftToolRail
          activeTool={activeTool}
          isPanelOpen={isLeftPanelOpen}
          onSelectTool={(tool) => {
            if (isLeftPanelOpen && activeTool === tool) setIsLeftPanelOpen(false);
            else {
              setActiveTool(tool);
              setIsLeftPanelOpen(true);
            }
          }}
        />

        {isLeftPanelOpen && (
          <LeftContentPanel
            activeTool={activeTool}
            onCollapse={() => setIsLeftPanelOpen(false)}
            assets={assets}
            onUploadAudioClick={() => audioInputRef.current?.click()}
            onLoadDemo={() => handleLoadDemo()}
            onUploadCustomBackdrop={handleUploadCustomBackdrop}
            onSelectBackdropAsset={(asset) => {
              if (asset.kind === "image" && asset.url) {
                const img = new Image();
                img.onload = () => {
                  setBackdropImage(img);
                  setStyle((prev) => ({ ...prev, backgroundType: "custom_image" }));
                };
                img.src = asset.url;
              }
            }}
            customBackdropName={customBackdropName}
            hasAudio={hasAudio}
            audioFileName={audioFileName}
            audioSampleRate={audioSampleRate}
            audioChannels={audioChannels}
            durationMs={durationMs}
            separationMode={separationMode}
            onSelectSeparationMode={(mode) => runSeparation(mode)}
            isSeparating={isSeparating}
            separationProgress={separationProgress}
            separationStage={separationStage}
            monoFallback={monoFallback}
            mixer={mixer}
            onMixerChange={(patch) => setMixer((prev) => ({ ...prev, ...patch }))}
            bgmName={bgmName}
            onUploadBgmFile={handleUploadBgmFile}
            onRemoveBgm={() => {
              bgmBufferRef.current = null;
              setBgmName(null);
            }}
            onCreateBedFromMp3={handleCreateBedFromMp3}
            isCreatingBed={isCreatingBed}
            onDownloadBedWav={handleDownloadBedWav}
            onNormalizeAudio={handleNormalizeAudio}
            onDetectSilence={handleDetectSilence}
            silenceSummary={silenceSummary}
            songTitle={songTitle}
            songArtist={songArtist}
            onSongTitleChange={setSongTitle}
            onSongArtistChange={setSongArtist}
            rawLyrics={rawLyrics}
            onRawLyricsChange={setRawLyrics}
            onImportLyricsFile={handleImportLyricsFile}
            onAutoDistribute={handleAutoDistribute}
            onAiSyncLyrics={handleAiSyncLyrics}
            onAiTranscribe={handleAiTranscribe}
            isSyncing={isSyncing}
            isTranscribing={isTranscribing}
            stanzas={stanzas}
            selectedLineId={selectedLineId}
            onSelectLine={setSelectedLineId}
            onSeekMs={handleSeekMs}
            onUpdateLineText={(lineId, text) =>
              setStanzas((prev) =>
                prev.map((s) => ({
                  ...s,
                  lines: s.lines.map((l) =>
                    l.id === lineId ? { ...l, text, words: buildWordsForLine(text, l.startMs, l.endMs) } : l
                  ),
                }))
              )
            }
            onDeleteLine={handleDeleteLine}
            onSplitLine={handleSplitLine}
            onMergeLineWithNext={handleMergeLineWithNext}
            onGlobalOffsetMs={handleGlobalOffsetMs}
            onAddLineToStanza={(stanzaId) => {
              pushUndo();
              setStanzas((prev) =>
                prev.map((s) => {
                  if (s.id !== stanzaId) return s;
                  const last = s.lines[s.lines.length - 1];
                  const startMs = last ? last.endMs + 250 : Math.round(currentTimeMsRef.current);
                  const endMs = startMs + 3000;
                  const line = {
                    id: uid("line"),
                    text: "New lyric line",
                    startMs,
                    endMs,
                    words: buildWordsForLine("New lyric line", startMs, endMs),
                    timingPrecision: "line" as const,
                  };
                  setSelectedLineId(line.id);
                  return { ...s, lines: [...s.lines, line] };
                })
              );
            }}
            onAddStanza={() => {
              pushUndo();
              const startMs = Math.round(currentTimeMsRef.current);
              const line = {
                id: uid("line"),
                text: "New stanza line",
                startMs,
                endMs: startMs + 3200,
                words: buildWordsForLine("New stanza line", startMs, startMs + 3200),
                timingPrecision: "line" as const,
              };
              setStanzas((prev) => [
                ...prev,
                { id: uid("stanza"), label: `Stanza ${prev.length + 1}`, singerRole: "duet", lines: [line] },
              ]);
              setSelectedLineId(line.id);
            }}
            onUpdateStanzaStyle={(stanzaId, patch) => {
              pushUndo();
              setStanzas((prev) => prev.map((s) => (s.id === stanzaId ? { ...s, ...patch } : s)));
            }}
            onUpdateStanzaLabel={(stanzaId, label) =>
              setStanzas((prev) => prev.map((s) => (s.id === stanzaId ? { ...s, label } : s)))
            }
            overlays={overlays}
            selectedOverlayId={selectedOverlayId}
            onAddOverlay={handleAddOverlay}
            onSelectOverlay={(id) => setSelectedOverlayId(id)}
            onDeleteOverlay={(id) => {
              pushUndo();
              setOverlays((prev) => prev.filter((o) => o.id !== id));
              if (selectedOverlayId === id) setSelectedOverlayId(null);
            }}
            customTemplates={customTemplates}
            onApplyTemplate={(tpl) => {
              pushUndo();
              setStyle((prev) => ({ ...prev, ...tpl.stylePatch }));
              showNotice("success", `Applied "${tpl.name}" template.`);
            }}
            onSaveCustomTemplate={(name) => {
              const tpl: SavedTemplate = {
                id: uid("tpl"),
                name,
                description: "Custom saved studio preset",
                category: "Custom",
                accent: style.activeColor,
                bgPreview: `linear-gradient(135deg, ${style.solidColor || "#0D0F15"}, ${style.activeColor}33)`,
                sampleLine: songTitle || "Custom Style",
                recommendedAspect: exportSettings.resolution,
                isCustom: true,
                stylePatch: structuredClone(style),
              };
              setCustomTemplates((prev) => [tpl, ...prev]);
              showNotice("success", `Saved template "${name}".`);
            }}
            onDeleteCustomTemplate={(id) => setCustomTemplates((prev) => prev.filter((t) => t.id !== id))}
            style={style}
            onStyleChange={(patch) => setStyle((prev) => ({ ...prev, ...patch }))}
            branding={branding}
            onBrandingChange={(patch) => setBranding((prev) => ({ ...prev, ...patch }))}
            onUploadLogoFile={handleUploadLogoFile}
            exportSettings={exportSettings}
            onExportSettingsChange={(patch) => setExportSettings((prev) => ({ ...prev, ...patch }))}
            onSelectElement={setSelectedElement}
          />
        )}

        <PreviewStage
          hasAudio={hasAudio}
          isLoadingAudio={isLoadingAudio}
          isPlaying={isPlaying}
          currentTimeMs={currentTimeMs}
          durationMs={durationMs}
          stanzas={stanzas}
          style={style}
          onStyleChange={(patch) => setStyle((prev) => ({ ...prev, ...patch }))}
          branding={branding}
          overlays={overlays}
          onUpdateOverlay={(id, patch) =>
            setOverlays((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))
          }
          trackStates={trackStates}
          selectedElement={selectedElement}
          selectedOverlayId={selectedOverlayId}
          onSelectElement={setSelectedElement}
          onSelectOverlay={setSelectedOverlayId}
          exportSettings={exportSettings}
          previewQuality={previewQuality}
          playbackRate={mixer.playbackRate}
          onPlaybackRateChange={(rate) => setMixer((prev) => ({ ...prev, playbackRate: rate }))}
          songTitle={songTitle}
          songArtist={songArtist}
          backdropImage={backdropImage}
          backdropVideo={backdropVideo}
          logoImage={logoImage}
          getSpectrumData={getSpectrumData}
          onTogglePlay={handleTogglePlay}
          onSeekMs={handleSeekMs}
          onUploadAudioClick={() => audioInputRef.current?.click()}
          onLoadDemo={() => handleLoadDemo()}
          isTapSyncActive={isTapSyncActive}
          onToggleTapSync={handleToggleTapSync}
          onTapStamp={handleTapStamp}
          tapNextLineText={flatLines[tapCursor]?.text ?? null}
          stageContainerRef={stageContainerRef}
        />

        <PropertiesInspector
          selectedElement={selectedElement}
          activeTab={inspectorTab}
          onTabChange={setInspectorTab}
          style={style}
          onStyleChange={(patch) => setStyle((prev) => ({ ...prev, ...patch }))}
          onSingerPresetChange={(role: "male" | "female" | "duet", patch: Partial<SingerStylePreset>) =>
            setStyle((prev) => ({
              ...prev,
              singerPresets: {
                ...prev.singerPresets,
                [role]: { ...prev.singerPresets[role], ...patch },
              },
            }))
          }
          branding={branding}
          onBrandingChange={(patch) => setBranding((prev) => ({ ...prev, ...patch }))}
          selectedOverlay={selectedOverlay}
          onUpdateOverlay={(id, patch) =>
            setOverlays((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)))
          }
          onResetTransform={() =>
            setStyle((prev) => ({
              ...prev,
              positionPreset: "center",
              horizontalOffset: 0,
              verticalOffset: 0,
              align: "center",
            }))
          }
        />
      </div>

      {/* F. Resizable Multitrack Timeline */}
      <TimelineEditor
        hasAudio={hasAudio}
        durationMs={durationMs}
        currentTimeMs={currentTimeMs}
        waveformPeaks={waveformPeaks}
        bgmName={bgmName}
        bgmOffsetMs={mixer.bgmOffsetMs}
        stanzas={stanzas}
        style={style}
        branding={branding}
        overlays={overlays}
        trackStates={trackStates}
        onToggleTrackProp={(track, prop) =>
          setTrackStates((prev) => ({
            ...prev,
            [track]: { ...prev[track], [prop]: !prev[track][prop] },
          }))
        }
        selectedLineId={selectedLineId}
        selectedOverlayId={selectedOverlayId}
        onSelectLine={setSelectedLineId}
        onSelectOverlay={setSelectedOverlayId}
        onSelectElement={setSelectedElement}
        onSeekMs={handleSeekMs}
        onUpdateLineTiming={handleUpdateLineTiming}
      />

      {/* Modals */}
      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        hasAudio={Boolean(instBufferRef.current)}
        durationMs={durationMs}
        hasBgm={Boolean(bgmBufferRef.current)}
        exportSettings={exportSettings}
        onExportSettingsChange={(patch) => setExportSettings((prev) => ({ ...prev, ...patch }))}
        isExporting={isExporting}
        exportProgress={exportProgress}
        exportStage={exportStage}
        exportError={exportError}
        exportCompleteLabel={exportCompleteLabel}
        onStartExport={handleStartExport}
        onCancelExport={() => exportAbortRef.current?.abort()}
        onDownloadStemWav={handleDownloadStemWav}
        onDownloadBedWav={handleDownloadBedWav}
        onDownloadSubtitles={handleDownloadSubtitles}
        hasLyrics={stanzas.length > 0}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
