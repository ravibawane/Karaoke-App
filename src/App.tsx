import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { ExportModal } from "./components/ExportModal";
import { LeftContentPanel } from "./components/LeftContentPanel";
import { LeftToolRail } from "./components/LeftToolRail";
import { ManualSyncWorkspace } from "./components/ManualSyncWorkspace";
import { PreviewStage } from "./components/PreviewStage";
import { ProjectDashboard } from "./components/ProjectDashboard";
import { PropertiesInspector } from "./components/PropertiesInspector";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { StemStudioModal } from "./components/StemStudioModal";
import { TimelineEditor } from "./components/TimelineEditor";
import { TopBar } from "./components/TopBar";
import {
  computeWaveformPeaks,
  createDemoProject,
  encodeAiSyncWavBlob,
  encodeWavBlob,
  mixFiveStemsToKaraokeBuffers,
  separateAudioStems,
  separateFiveStems,
  type FiveStemBuffers,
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
  getLineSyncStatus,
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
  DEFAULT_FIVE_STEM_MIXER,
  DEFAULT_MIXER,
  DEFAULT_STYLE,
  DEFAULT_TRACK_STATES,
  GENERATED_BACKDROPS,
  RESOLUTION_DIMENSIONS,
  SEPARATION_MODES,
  type BrandingSettings,
  type ExportSettings,
  type FiveStemMixerState,
  type InspectorTabId,
  type LeftToolId,
  type LyricLine,
  type LyricStanza,
  type LyricStyle,
  type ManualSyncGranularity,
  type MixerSettings,
  type OverlayTextItem,
  type PreviewQuality,
  type ProjectAsset,
  type ProjectRecord,
  type ResolutionPreset,
  type SavedLyricsRecord,
  type SavedTemplate,
  type SelectedElementType,
  type SeparationMode,
  type SingerStylePreset,
  type StemId,
  type SyncMode,
  type SyncStatus,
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
const SAVED_LYRICS_KEY = "cadence_saved_lyrics_v1";

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function parseApiJson<T>(resp: Response, fallbackLabel: string): Promise<T> {
  const contentType = resp.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = (await resp.json()) as T & { error?: string };
    if (!resp.ok) throw new Error(data.error || `${fallbackLabel} failed (${resp.status}).`);
    return data;
  }
  const text = await resp.text().catch(() => "");
  if (resp.status === 413 || /413|too large/i.test(text)) {
    throw new Error("Audio file is too large for the AI sync request. Please try a shorter track or use Tap-to-Sync.");
  }
  if (resp.status === 504 || resp.status === 502 || /timeout|gateway/i.test(text)) {
    throw new Error("AI sync timed out waiting for the server. Please try again in a moment.");
  }
  throw new Error(`${fallbackLabel} returned an unexpected response (${resp.status}).`);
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

interface PitchAudioElement extends HTMLAudioElement {
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
}

function applyPreservesPitch(el: HTMLAudioElement, enabled = true): void {
  const p = el as PitchAudioElement;
  try {
    p.preservesPitch = enabled;
    p.webkitPreservesPitch = enabled;
    p.mozPreservesPitch = enabled;
  } catch {
    // ignore unsupported browsers
  }
}

function normalizeLyricMatch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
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
  const [savedLyrics, setSavedLyrics] = useState<SavedLyricsRecord[]>(() =>
    loadJson<SavedLyricsRecord[]>(SAVED_LYRICS_KEY, [])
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

  // Undo / Redo history (refs prevent React StrictMode double-updater bugs)
  const [historyPast, setHistoryPast] = useState<SnapshotState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<SnapshotState[]>([]);
  const historyPastRef = useRef<SnapshotState[]>([]);
  const historyFutureRef = useRef<SnapshotState[]>([]);
  const snapshotRef = useRef<SnapshotState>({ stanzas, style, branding, overlays });
  snapshotRef.current = { stanzas, style, branding, overlays };

  const pushUndo = useCallback(() => {
    const cur = snapshotRef.current;
    const snap: SnapshotState = {
      stanzas: structuredClone(cur.stanzas),
      style: structuredClone(cur.style),
      branding: structuredClone(cur.branding),
      overlays: structuredClone(cur.overlays),
    };
    const nextPast = [...historyPastRef.current.slice(-29), snap];
    historyPastRef.current = nextPast;
    historyFutureRef.current = [];
    setHistoryPast(nextPast);
    setHistoryFuture([]);
    setSaveStatus("unsaved");
  }, []);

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
  const [isStemStudioOpen, setIsStemStudioOpen] = useState(false);
  const [fiveStemMixer, setFiveStemMixer] = useState<FiveStemMixerState>(DEFAULT_FIVE_STEM_MIXER);
  const [isSeparatingFiveStems, setIsSeparatingFiveStems] = useState(false);
  const [fiveStemProgress, setFiveStemProgress] = useState(0);
  const [fiveStemStage, setFiveStemStage] = useState("");
  const [fiveStemsVersion, setFiveStemsVersion] = useState(0);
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

  // Playback, Manual Sync & Tap-to-Sync
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isTapSyncActive, setIsTapSyncActive] = useState(false);
  const [tapCursor, setTapCursor] = useState(0);
  const [syncMode, setSyncMode] = useState<SyncMode>("ai");
  const [hasEnteredManualOnce, setHasEnteredManualOnce] = useState(false);
  const [manualGranularity, setManualGranularity] = useState<ManualSyncGranularity>("line");
  const [selectedWordIndex, setSelectedWordIndex] = useState(0);
  const [isReviewing, setIsReviewing] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [pauseAfterStamp, setPauseAfterStamp] = useState(false);
  const [preserveManualOnAi, setPreserveManualOnAi] = useState(true);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStartMs, setLoopStartMs] = useState(0);
  const [loopEndMs, setLoopEndMs] = useState(0);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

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
  const fiveStemsRef = useRef<FiveStemBuffers | null>(null);
  const fiveStemCacheRef = useRef<Map<string, FiveStemBuffers>>(new Map());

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
  const preReviewSpeedRef = useRef(0.5);

  // Pitch-preserving HTMLAudioElement refs (original media timeline, preservesPitch = true)
  const instElRef = useRef<HTMLAudioElement | null>(null);
  const vocalElRef = useRef<HTMLAudioElement | null>(null);
  const bgmElRef = useRef<HTMLAudioElement | null>(null);
  const instUrlRef = useRef<string | null>(null);
  const vocalUrlRef = useRef<string | null>(null);
  const bgmUrlRef = useRef<string | null>(null);
  const mediaSrcConnectedRef = useRef(false);
  const playbackModeRef = useRef<"element" | "buffer">("element");
  const bgmDelayTimerRef = useRef<number | null>(null);
  const loopEnabledRef = useRef(false);
  const loopStartMsRef = useRef(0);
  const loopEndMsRef = useRef(0);

  useEffect(() => {
    loopEnabledRef.current = loopEnabled;
    loopStartMsRef.current = loopStartMs;
    loopEndMsRef.current = loopEndMs;
  }, [loopEnabled, loopStartMs, loopEndMs]);

  useEffect(() => {
    return () => {
      if (bgmDelayTimerRef.current !== null) window.clearTimeout(bgmDelayTimerRef.current);
      for (const ref of [instUrlRef, vocalUrlRef, bgmUrlRef]) {
        if (ref.current) {
          URL.revokeObjectURL(ref.current);
          ref.current = null;
        }
      }
    };
  }, []);

  const hasAudio = durationMs > 0;
  const flatLines = useMemo(() => flattenLines(stanzas), [stanzas]);
  const selectedLineContext = useMemo(() => {
    if (!selectedLineId) return null;
    for (const s of stanzas) {
      const l = s.lines.find((item) => item.id === selectedLineId);
      if (l) return { stanza: s, line: l };
    }
    return null;
  }, [stanzas, selectedLineId]);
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

  // Persist saved lyrics library
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_LYRICS_KEY, JSON.stringify(savedLyrics));
    } catch {
      // ignore quota
    }
  }, [savedLyrics]);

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
      fiveStemsRef.current = null;
      fiveStemCacheRef.current.clear();
      setFiveStemsVersion((v) => v + 1);
      setFiveStemMixer(DEFAULT_FIVE_STEM_MIXER);
      bgmBufferRef.current = null;
      if (bgmUrlRef.current) {
        URL.revokeObjectURL(bgmUrlRef.current);
        bgmUrlRef.current = null;
      }
      if (bgmElRef.current) {
        bgmElRef.current.pause();
        bgmElRef.current.removeAttribute("src");
        bgmElRef.current.load();
      }
      for (const [elRef, urlRef] of [
        [instElRef, instUrlRef],
        [vocalElRef, vocalUrlRef],
      ] as const) {
        if (urlRef.current) {
          URL.revokeObjectURL(urlRef.current);
          urlRef.current = null;
        }
        if (elRef.current) {
          elRef.current.pause();
          elRef.current.removeAttribute("src");
          elRef.current.load();
        }
      }
      setBgmName(null);
      setLoopEnabled(false);
      setLoopStartMs(0);
      setLoopEndMs(0);
      setIsReviewing(false);
      setSelectedWordIndex(0);
      historyPastRef.current = [];
      historyFutureRef.current = [];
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
    fiveStemsRef.current = null;
    fiveStemCacheRef.current.clear();
    setFiveStemsVersion((v) => v + 1);
    setFiveStemMixer(DEFAULT_FIVE_STEM_MIXER);
    setLoopEnabled(false);
    setLoopStartMs(0);
    setLoopEndMs(0);
    setIsReviewing(false);
    setSelectedWordIndex(0);
    setSelectedLineId(proj.stanzas?.[0]?.lines?.[0]?.id ?? null);
    historyPastRef.current = [];
    historyFutureRef.current = [];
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

  // Audio Graph Setup (routes both pitch-preserving <audio> elements & fallback buffer nodes)
  const ensureMediaElements = useCallback(() => {
    const createEl = () => {
      const el = document.createElement("audio");
      el.preload = "auto";
      el.crossOrigin = "anonymous";
      applyPreservesPitch(el, true);
      return el;
    };
    if (!instElRef.current) instElRef.current = createEl();
    if (!vocalElRef.current) vocalElRef.current = createEl();
    if (!bgmElRef.current) bgmElRef.current = createEl();
    return { instEl: instElRef.current, vocalEl: vocalElRef.current, bgmEl: bgmElRef.current };
  }, []);

  const assignBufferToElement = useCallback(
    (
      elRef: MutableRefObject<HTMLAudioElement | null>,
      urlRef: MutableRefObject<string | null>,
      buffer: AudioBuffer | null
    ) => {
      ensureMediaElements();
      const el = elRef.current;
      if (!el) return;
      el.pause();
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      if (!buffer) {
        el.removeAttribute("src");
        el.load();
        return;
      }
      const blob = encodeWavBlob(buffer);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      el.src = url;
      applyPreservesPitch(el, true);
      el.load();
    },
    [ensureMediaElements]
  );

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
    instGain.gain.value =
      !trackStates.audio.visible || mixer.instrumentalMuted || mixer.vocalSolo
        ? 0
        : mixer.instrumentalVolume;
    vocalGain.gain.value = !trackStates.audio.visible
      ? 0
      : mixer.vocalSolo
      ? 1.0
      : mixer.guideVocalPercent / 100;
    bgmGain.gain.value =
      !trackStates.bgm.visible || mixer.bgmMuted || mixer.vocalSolo ? 0 : mixer.bgmVolume;
    master.gain.value = mixer.masterVolume;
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

    // Attach MediaElementAudioSourceNode once per element for pitch-preserving variable speed
    if (!mediaSrcConnectedRef.current) {
      const { instEl, vocalEl, bgmEl } = ensureMediaElements();
      try {
        ctx.createMediaElementSource(instEl).connect(instGain);
        ctx.createMediaElementSource(vocalEl).connect(vocalGain);
        ctx.createMediaElementSource(bgmEl).connect(bgmGain);
        mediaSrcConnectedRef.current = true;
      } catch {
        // Fallback to BufferSourceNode if environment restricts media element capture
        mediaSrcConnectedRef.current = false;
      }
    }
    return ctx;
  }, [ensureMediaElements]);

  // Live gain & pitch-preserving playback rate updates
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (ctx) {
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
    }

    if (instSourceRef.current) instSourceRef.current.playbackRate.value = mixer.playbackRate;
    if (vocalSourceRef.current) vocalSourceRef.current.playbackRate.value = mixer.playbackRate;
    if (bgmSourceRef.current) bgmSourceRef.current.playbackRate.value = mixer.playbackRate;

    for (const el of [instElRef.current, vocalElRef.current, bgmElRef.current]) {
      if (!el) continue;
      applyPreservesPitch(el, true);
      try {
        el.playbackRate = mixer.playbackRate;
      } catch {
        // ignore unsupported speed clamps
      }
    }
  }, [mixer, trackStates.audio.visible, trackStates.bgm.visible]);

  const stopActiveSources = useCallback(() => {
    if (bgmDelayTimerRef.current !== null) {
      window.clearTimeout(bgmDelayTimerRef.current);
      bgmDelayTimerRef.current = null;
    }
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
    for (const el of [instElRef.current, vocalElRef.current, bgmElRef.current]) {
      if (el) {
        try {
          el.pause();
        } catch {
          // ignore
        }
      }
    }
    if (backdropVideo) backdropVideo.pause();
  }, [backdropVideo]);

  const startBufferPlaybackFrom = useCallback(
    (startMs: number) => {
      const inst = instBufferRef.current;
      const vocal = vocalBufferRef.current;
      if (!inst || !vocal) return;

      const ctx = ensureAudioGraph();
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
        bgmSrc.playbackRate.value = mixer.playbackRate;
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
          bgmSrc.start(startAt + (bgmStartSec - offsetSec) / Math.max(0.25, mixer.playbackRate), 0);
        }
        bgmSourceRef.current = bgmSrc;
      }

      playbackModeRef.current = "buffer";
      playStartedAtCtxRef.current = startAt;
      playStartOffsetSecRef.current = offsetSec;
      isPlayingRef.current = true;
      setIsPlaying(true);
    },
    [ensureAudioGraph, mixer.bgmOffsetMs, mixer.bgmLoop, mixer.playbackRate]
  );

  const startPlaybackFrom = useCallback(
    (startMs: number) => {
      const inst = instBufferRef.current;
      const vocal = vocalBufferRef.current;
      if (!inst || !vocal) return;

      const ctx = ensureAudioGraph();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      stopActiveSources();

      const offsetSec = Math.max(0, Math.min(inst.duration - 0.05, startMs / 1000));
      const instEl = instElRef.current;
      const vocalEl = vocalElRef.current;
      const bgmEl = bgmElRef.current;

      if (backdropVideo && style.backgroundType === "custom_video") {
        try {
          backdropVideo.currentTime = offsetSec % Math.max(1, backdropVideo.duration || 1);
          backdropVideo.play().catch(() => {});
        } catch {
          // ignore
        }
      }

      // Prefer pitch-preserving HTMLAudioElement playback when Blob URLs are ready
      if (mediaSrcConnectedRef.current && instEl && vocalEl && instUrlRef.current && vocalUrlRef.current) {
        try {
          applyPreservesPitch(instEl, true);
          applyPreservesPitch(vocalEl, true);
          instEl.playbackRate = mixer.playbackRate;
          vocalEl.playbackRate = mixer.playbackRate;
          instEl.currentTime = offsetSec;
          vocalEl.currentTime = offsetSec;
          playbackModeRef.current = "element";
          isPlayingRef.current = true;
          setIsPlaying(true);

          const p1 = instEl.play();
          const p2 = vocalEl.play();
          p1?.catch(() => {
            if (isPlayingRef.current && playbackModeRef.current === "element") {
              stopActiveSources();
              startBufferPlaybackFrom(startMs);
            }
          });
          p2?.catch(() => {});

          if (bgmEl && bgmBufferRef.current && bgmUrlRef.current) {
            const bgmStartSec = Math.max(0, mixer.bgmOffsetMs / 1000);
            applyPreservesPitch(bgmEl, true);
            bgmEl.playbackRate = mixer.playbackRate;
            bgmEl.loop = mixer.bgmLoop;
            if (offsetSec >= bgmStartSec) {
              const intoBgm = mixer.bgmLoop
                ? (offsetSec - bgmStartSec) % bgmBufferRef.current.duration
                : offsetSec - bgmStartSec;
              if (mixer.bgmLoop || intoBgm < bgmBufferRef.current.duration) {
                bgmEl.currentTime = Math.max(0, intoBgm);
                bgmEl.play().catch(() => {});
              }
            } else {
              const waitMs = Math.max(
                0,
                ((bgmStartSec - offsetSec) / Math.max(0.25, mixer.playbackRate)) * 1000
              );
              bgmDelayTimerRef.current = window.setTimeout(() => {
                if (isPlayingRef.current && bgmElRef.current && bgmUrlRef.current) {
                  bgmElRef.current.currentTime = 0;
                  bgmElRef.current.play().catch(() => {});
                }
              }, waitMs);
            }
          }
          return;
        } catch {
          // Fall through to AudioBufferSourceNode fallback
        }
      }

      startBufferPlaybackFrom(startMs);
    },
    [
      ensureAudioGraph,
      stopActiveSources,
      startBufferPlaybackFrom,
      mixer.bgmOffsetMs,
      mixer.bgmLoop,
      mixer.playbackRate,
      backdropVideo,
      style.backgroundType,
    ]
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
      const start =
        loopEnabledRef.current && loopEndMsRef.current > loopStartMsRef.current + 100
          ? currentTimeMsRef.current < loopStartMsRef.current || currentTimeMsRef.current >= loopEndMsRef.current - 50
            ? loopStartMsRef.current
            : currentTimeMsRef.current
          : currentTimeMsRef.current >= durationMs - 80
          ? 0
          : currentTimeMsRef.current;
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
      } else {
        if (instElRef.current && instUrlRef.current) {
          try {
            instElRef.current.currentTime = clamped / 1000;
          } catch {
            // ignore
          }
        }
        if (vocalElRef.current && vocalUrlRef.current) {
          try {
            vocalElRef.current.currentTime = clamped / 1000;
          } catch {
            // ignore
          }
        }
        if (backdropVideo && style.backgroundType === "custom_video") {
          try {
            backdropVideo.currentTime = (clamped / 1000) % Math.max(1, backdropVideo.duration || 1);
          } catch {
            // ignore
          }
        }
      }
    },
    [durationMs, startPlaybackFrom, backdropVideo, style.backgroundType]
  );

  // Sync playback clock directly to the original media timeline (never elapsed wall-clock)
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (isPlayingRef.current) {
        let posMs = currentTimeMsRef.current;
        if (playbackModeRef.current === "element" && instElRef.current && instUrlRef.current) {
          posMs = Math.max(0, instElRef.current.currentTime * 1000);
          // Re-align vocal stem if browser drift exceeds 80ms
          if (vocalElRef.current && vocalUrlRef.current) {
            const drift = Math.abs(vocalElRef.current.currentTime - instElRef.current.currentTime);
            if (drift > 0.08) {
              try {
                vocalElRef.current.currentTime = instElRef.current.currentTime;
              } catch {
                // ignore
              }
            }
          }
        } else if (audioCtxRef.current) {
          const elapsedSec =
            (audioCtxRef.current.currentTime - playStartedAtCtxRef.current) * mixer.playbackRate;
          posMs = Math.max(0, (playStartOffsetSecRef.current + elapsedSec) * 1000);
        }

        // Enforce A–B Loop region without altering stored timestamps
        if (
          loopEnabledRef.current &&
          loopEndMsRef.current > loopStartMsRef.current + 100 &&
          posMs >= loopEndMsRef.current
        ) {
          const restartMs = loopStartMsRef.current;
          currentTimeMsRef.current = restartMs;
          setCurrentTimeMs(restartMs);
          startPlaybackFrom(restartMs);
        } else if (posMs >= durationMs && durationMs > 0) {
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
  }, [durationMs, pausePlayback, startPlaybackFrom, mixer.playbackRate]);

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
        assignBufferToElement(instElRef, instUrlRef, cached.instrumental);
        assignBufferToElement(vocalElRef, vocalUrlRef, cached.vocalGuide);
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
        assignBufferToElement(instElRef, instUrlRef, result.instrumental);
        assignBufferToElement(vocalElRef, vocalUrlRef, result.vocalGuide);
        setMonoFallback(result.monoFallback);
        if (wasPlaying) startPlaybackFrom(resumeMs);
        showNotice("success", `Instrumental ready (${SEPARATION_MODES.find((m) => m.id === mode)?.name}).`);
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Audio separation failed.");
      } finally {
        setIsSeparating(false);
      }
    },
    [pausePlayback, startPlaybackFrom, assignBufferToElement, showNotice]
  );

  // 5-Stem Vocal Studio Separation & Mix Application
  const runFiveStemSeparation = useCallback(
    async (mode: SeparationMode, hiFi: boolean) => {
      const src = originalBufferRef.current;
      if (!src) return;
      const safeMode: SeparationMode = mode === "original" ? "adaptive_spectral" : mode;
      const cacheKey = `${safeMode}_${hiFi ? "hifi" : "std"}`;
      const cached = fiveStemCacheRef.current.get(cacheKey);
      if (cached) {
        fiveStemsRef.current = cached;
        setSeparationMode(safeMode);
        setMonoFallback(cached.monoFallback);
        setFiveStemsVersion((v) => v + 1);
        return;
      }

      setIsSeparatingFiveStems(true);
      setFiveStemProgress(4);
      setFiveStemStage(hiFi ? "Initializing Hi-Fi 5-stem separation..." : "Initializing 5-stem separation...");
      setSeparationMode(safeMode);
      try {
        const result = await separateFiveStems(src, safeMode, hiFi, (pct, stg) => {
          setFiveStemProgress(pct);
          setFiveStemStage(stg);
        });
        fiveStemCacheRef.current.set(cacheKey, result);
        fiveStemsRef.current = result;
        setMonoFallback(result.monoFallback);
        setFiveStemsVersion((v) => v + 1);
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "5-stem separation failed.");
      } finally {
        setIsSeparatingFiveStems(false);
      }
    },
    [showNotice]
  );

  const handleOpenStemStudio = useCallback(() => {
    if (!originalBufferRef.current) {
      showNotice("info", "Upload an audio track first to open the 5-Stem Vocal Studio.");
      return;
    }
    pausePlayback();
    setIsStemStudioOpen(true);
    const activeMode: SeparationMode =
      separationMode === "original" ? "adaptive_spectral" : separationMode;
    const cacheKey = `${activeMode}_${fiveStemMixer.hiFi ? "hifi" : "std"}`;
    if (!fiveStemsRef.current || !fiveStemCacheRef.current.has(cacheKey)) {
      void runFiveStemSeparation(activeMode, fiveStemMixer.hiFi);
    }
  }, [pausePlayback, separationMode, fiveStemMixer.hiFi, runFiveStemSeparation, showNotice]);

  const handleApplyFiveStemMix = useCallback(
    (nextState: FiveStemMixerState) => {
      const stems = fiveStemsRef.current;
      if (!stems) return;
      const { instrumental, vocalGuide } = mixFiveStemsToKaraokeBuffers(stems, nextState);
      instBufferRef.current = instrumental;
      vocalBufferRef.current = vocalGuide;
      assignBufferToElement(instElRef, instUrlRef, instrumental);
      assignBufferToElement(vocalElRef, vocalUrlRef, vocalGuide);
      setFiveStemMixer(nextState);
      // Set main mixer to unity so preview & exported video match the 5-stem mix 1:1
      setMixer((prev) => ({
        ...prev,
        guideVocalPercent: 100,
        instrumentalVolume: 1.0,
        instrumentalMuted: false,
        vocalSolo: false,
      }));
      const anyInstAudible =
        (!nextState.stems.bass.muted && nextState.stems.bass.volume > 0.01) ||
        (!nextState.stems.drums.muted && nextState.stems.drums.volume > 0.01) ||
        (!nextState.stems.other.muted && nextState.stems.other.volume > 0.01);
      setWaveformPeaks(
        computeWaveformPeaks(anyInstAudible ? instrumental : vocalGuide, 1600)
      );
      setIsStemStudioOpen(false);
      setSaveStatus("unsaved");
      showNotice("success", "5-stem vocal mix applied to preview and video export.");
    },
    [assignBufferToElement, showNotice]
  );

  const handleDownloadSingleStem = useCallback(
    (id: StemId) => {
      const stems = fiveStemsRef.current;
      if (!stems) return;
      const slug = (songTitle || audioFileName || "track")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const labelMap: Record<StemId, string> = {
        leadVocals: "lead-vocals",
        backingVocals: "backing-vocals",
        bass: "bass",
        drums: "drums",
        other: "other",
      };
      triggerDownload(encodeWavBlob(stems[id]), `${slug || "track"}-${labelMap[id]}.wav`);
    },
    [songTitle, audioFileName]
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
        fiveStemsRef.current = null;
        fiveStemCacheRef.current.clear();
        setFiveStemsVersion((v) => v + 1);
        setFiveStemMixer(DEFAULT_FIVE_STEM_MIXER);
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

        // Preserve full-quality compressed audio (MP3/M4A/OGG/AAC/WebM/FLAC) up to 7 MB for crisp AI sync;
        // otherwise encode a crisp mono WAV (up to 6 MB, typically 10–16 kHz) instead of muffled 6 kHz.
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        const extMimeMap: Record<string, string> = {
          mp3: "audio/mp3",
          m4a: "audio/mp4",
          mp4: "audio/mp4",
          ogg: "audio/ogg",
          aac: "audio/aac",
          webm: "audio/webm",
          flac: "audio/flac",
          wav: "audio/wav",
        };
        const resolvedMime = file.type || extMimeMap[ext] || "audio/mp3";
        const isCompressed = resolvedMime !== "audio/wav" && resolvedMime !== "audio/x-wav";
        if ((isCompressed && file.size <= 7 * 1024 * 1024) || file.size <= 5 * 1024 * 1024) {
          setAudioFileBlob({
            base64: arrayBufferToBase64(rawBytes),
            mimeType: resolvedMime === "audio/mpeg" ? "audio/mp3" : resolvedMime,
          });
        } else {
          const compactBlob = await encodeAiSyncWavBlob(decoded, 6_000_000);
          const compactBytes = await compactBlob.arrayBuffer();
          setAudioFileBlob({
            base64: arrayBufferToBase64(compactBytes),
            mimeType: "audio/wav",
          });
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
        fiveStemsRef.current = null;
        fiveStemCacheRef.current.clear();
        setFiveStemsVersion((v) => v + 1);
        setFiveStemMixer(DEFAULT_FIVE_STEM_MIXER);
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

        const compactBlob = await encodeAiSyncWavBlob(demo.audioBuffer, 2_500_000);
        const wavBytes = await compactBlob.arrayBuffer();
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
        assignBufferToElement(bgmElRef, bgmUrlRef, decoded);
        setBgmName(file.name);
        if (isPlayingRef.current) startPlaybackFrom(currentTimeMsRef.current);
        showNotice("success", `Background music "${file.name}" loaded.`);
      } catch {
        showNotice("error", "Could not decode background music file.");
      }
    },
    [ensureAudioGraph, assignBufferToElement, startPlaybackFrom, showNotice]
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
        assignBufferToElement(bgmElRef, bgmUrlRef, bedBuffer);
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
    [songTitle, assignBufferToElement, showNotice]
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
      const data = await parseApiJson<{ lyrics: string }>(resp, "Transcription");
      setRawLyrics(data.lyrics);
      showNotice("success", "Lyrics transcribed. Click AI Sync Lyrics to align timing.");
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setIsTranscribing(false);
    }
  }, [audioFileBlob, showNotice]);

  const handleAiSyncLyrics = useCallback(
    async (onlySelected = false) => {
      if (!audioFileBlob) {
        showNotice("error", "Upload an audio track first for AI sync.");
        return;
      }
      const targetStanza =
        onlySelected && selectedLineId
          ? stanzas.find((s) => s.lines.some((l) => l.id === selectedLineId)) ?? null
          : null;
      const lyricsPayload = targetStanza
        ? targetStanza.lines.map((l) => l.text).join("\n")
        : rawLyrics.trim() || stanzasToRawText(stanzas);
      if (!lyricsPayload.trim()) {
        showNotice("error", "Add or paste lyrics before running AI Sync.");
        return;
      }

      setIsSyncing(true);
      try {
        const resp = await fetch("/api/sync-lyrics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: audioFileBlob.base64,
            mimeType: audioFileBlob.mimeType,
            lyrics: lyricsPayload,
            durationMs,
            songTitle,
          }),
        });
        const data = await parseApiJson<{
          stanzas: Array<{
            label: string;
            lines: Array<{
              text: string;
              startMs: number;
              endMs: number;
              words?: Array<{ text: string; startMs: number; endMs: number }>;
            }>;
          }>;
          syncedLines?: number;
          anchoredLines?: number;
          totalInputLines?: number;
        }>(resp, "AI Sync");
        pushUndo();

        if (targetStanza) {
          const aiLines = data.stanzas.flatMap((s) => s.lines);
          setStanzas((prev) =>
            prev.map((s) => {
              if (s.id !== targetStanza.id) return s;
              const nextLines = s.lines.map((existing, idx) => {
                if (preserveManualOnAi && existing.syncStatus === "manual") return existing;
                const match =
                  aiLines.find((al) => normalizeLyricMatch(al.text) === normalizeLyricMatch(existing.text)) ??
                  aiLines[idx];
                if (!match) return existing;
                const hasWords = Array.isArray(match.words) && match.words.length > 0;
                return {
                  ...existing,
                  startMs: match.startMs,
                  endMs: match.endMs,
                  words: hasWords
                    ? match.words!.map((w) => ({ ...w, syncStatus: "ai" as const }))
                    : buildWordsForLine(existing.text, match.startMs, match.endMs),
                  timingPrecision: hasWords ? ("word" as const) : ("line" as const),
                  syncStatus: "ai" as const,
                };
              });
              return { ...s, lines: nextLines };
            })
          );
          showNotice("success", `Re-synced "${targetStanza.label}" with AI timing.`);
          return;
        }

        const existingFlat = flattenLines(stanzas);
        const usedExisting = new Set<string>();
        let globalIdx = 0;

        const mapped: LyricStanza[] = data.stanzas.map((s, sIdx) => {
          const prevStanza = stanzas[sIdx];
          return {
            id: uid("stanza"),
            label: s.label,
            singerRole: prevStanza?.singerRole ?? "duet",
            ...(prevStanza?.activeColor ? { activeColor: prevStanza.activeColor } : {}),
            ...(prevStanza?.inactiveColor ? { inactiveColor: prevStanza.inactiveColor } : {}),
            ...(prevStanza?.fontFamily ? { fontFamily: prevStanza.fontFamily } : {}),
            lines: s.lines.map((l) => {
              const norm = normalizeLyricMatch(l.text);
              const prevMatch =
                existingFlat.find(
                  (ex) => !usedExisting.has(ex.id) && normalizeLyricMatch(ex.text) === norm
                ) ?? existingFlat[globalIdx];
              globalIdx += 1;

              const preservedStyle = prevMatch
                ? {
                    ...(prevMatch.singerRole ? { singerRole: prevMatch.singerRole } : {}),
                    ...(prevMatch.activeColor ? { activeColor: prevMatch.activeColor } : {}),
                    ...(prevMatch.inactiveColor ? { inactiveColor: prevMatch.inactiveColor } : {}),
                    ...(prevMatch.fontFamily ? { fontFamily: prevMatch.fontFamily } : {}),
                  }
                : {};

              if (preserveManualOnAi && prevMatch && prevMatch.syncStatus === "manual") {
                usedExisting.add(prevMatch.id);
                return {
                  id: prevMatch.id,
                  text: l.text,
                  startMs: prevMatch.startMs,
                  endMs: prevMatch.endMs,
                  words: prevMatch.words,
                  timingPrecision: prevMatch.timingPrecision,
                  syncStatus: "manual" as const,
                  ...preservedStyle,
                };
              }

              const hasWords = Array.isArray(l.words) && l.words.length > 0;
              return {
                id: uid("line"),
                text: l.text,
                startMs: l.startMs,
                endMs: l.endMs,
                words: hasWords
                  ? l.words!.map((w) => ({ ...w, syncStatus: "ai" as const }))
                  : buildWordsForLine(l.text, l.startMs, l.endMs),
                timingPrecision: hasWords ? ("word" as const) : ("line" as const),
                syncStatus: "ai" as const,
                ...preservedStyle,
              };
            }),
          };
        });
        const preservedCount = mapped.reduce(
          (acc, s) => acc + s.lines.filter((l) => l.syncStatus === "manual").length,
          0
        );
        setStanzas(mapped);
        setSelectedLineId(mapped[0]?.lines[0]?.id ?? null);
        const totalLines =
          data.totalInputLines ?? mapped.reduce((acc, s) => acc + s.lines.length, 0);
        const alignedLines = data.anchoredLines ?? data.syncedLines ?? totalLines;
        const estimatedCount = Math.max(0, totalLines - alignedLines);
        const countSummary =
          estimatedCount > 0
            ? `${alignedLines}/${totalLines} lines matched, ${estimatedCount} estimated`
            : `${totalLines}/${totalLines} lines aligned`;
        showNotice(
          "success",
          preservedCount > 0
            ? `AI Sync complete (${countSummary} · ${preservedCount} manual kept).`
            : `AI Sync complete (${countSummary}).`
        );
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "AI sync failed.");
      } finally {
        setIsSyncing(false);
      }
    },
    [audioFileBlob, rawLyrics, stanzas, selectedLineId, preserveManualOnAi, durationMs, songTitle, pushUndo, showNotice]
  );

  // Lyric Line Editing Helpers
  const handleAutoDistribute = useCallback(() => {
    const next = distributeLyricsToStanzas(rawLyrics, durationMs || 180000).map((s) => ({
      ...s,
      singerRole: "duet" as const,
      lines: s.lines.map((l) => ({ ...l, timingPrecision: "line" as const, syncStatus: "review" as const })),
    }));
    if (next.length === 0) return;
    pushUndo();
    setStanzas(next);
    setSelectedLineId(next[0]?.lines[0]?.id ?? null);
    showNotice("info", "Lyrics spaced evenly across the track (marked Needs review).");
  }, [rawLyrics, durationMs, pushUndo, showNotice]);

  // Saved Lyrics Library Handlers
  const handleSaveCurrentLyrics = useCallback(
    (titleOverride?: string, artistOverride?: string) => {
      const cleanedRaw = rawLyrics.trim() || stanzasToRawText(stanzas).trim();
      if (!cleanedRaw) {
        showNotice("error", "Add or paste lyrics before saving to your library.");
        return;
      }
      const finalTitle =
        (titleOverride ?? songTitle).trim() || projectName.trim() || "Untitled Song";
      const finalArtist = (artistOverride ?? songArtist).trim();
      const totalLines = cleanedRaw
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0).length;
      const clonedStanzas =
        stanzas.length > 0
          ? JSON.parse(JSON.stringify(stanzas)) as LyricStanza[]
          : undefined;
      const hasTimestamps = Boolean(
        clonedStanzas &&
          clonedStanzas.some((s) =>
            s.lines.some(
              (l) =>
                l.syncStatus === "ai" ||
                l.syncStatus === "manual" ||
                l.endMs > l.startMs
            )
          )
      );

      const matchKey = `${finalTitle.toLowerCase()}::${finalArtist.toLowerCase()}`;
      let wasUpdated = false;
      setSavedLyrics((prev) => {
        const existingIdx = prev.findIndex(
          (item) => `${item.title.toLowerCase()}::${item.artist.toLowerCase()}` === matchKey
        );
        const record: SavedLyricsRecord = {
          id: existingIdx >= 0 ? prev[existingIdx].id : uid("lyrics"),
          title: finalTitle,
          artist: finalArtist,
          rawLyrics: cleanedRaw,
          stanzas: clonedStanzas,
          hasTimestamps,
          lineCount: totalLines,
          updatedAt: Date.now(),
        };
        if (existingIdx >= 0) {
          wasUpdated = true;
          return [record, ...prev.filter((_, i) => i !== existingIdx)];
        }
        return [record, ...prev];
      });
      showNotice(
        "success",
        wasUpdated
          ? `Updated saved lyrics for "${finalTitle}".`
          : `Saved lyrics for "${finalTitle}" to your library.`
      );
    },
    [rawLyrics, stanzas, songTitle, songArtist, projectName, showNotice]
  );

  const handleLoadSavedLyrics = useCallback(
    (record: SavedLyricsRecord, includeTimestamps: boolean) => {
      pushUndo();
      setSongTitle(record.title);
      setSongArtist(record.artist);
      setRawLyrics(record.rawLyrics);

      if (includeTimestamps && record.stanzas && record.stanzas.length > 0) {
        const fresh: LyricStanza[] = record.stanzas.map((s) => ({
          ...s,
          id: uid("stanza"),
          lines: s.lines.map((l) => ({
            ...l,
            id: uid("line"),
            words: l.words ? l.words.map((w) => ({ ...w })) : [],
          })),
        }));
        setStanzas(fresh);
        setSelectedLineId(fresh[0]?.lines[0]?.id ?? null);
        showNotice("success", `Loaded "${record.title}" with saved timestamps & colors.`);
      } else {
        const next = distributeLyricsToStanzas(record.rawLyrics, durationMs || 180000).map((s) => ({
          ...s,
          singerRole: "duet" as const,
          lines: s.lines.map((l) => ({
            ...l,
            timingPrecision: "line" as const,
            syncStatus: "unsynced" as const,
          })),
        }));
        setStanzas(next);
        setSelectedLineId(next[0]?.lines[0]?.id ?? null);
        showNotice(
          "info",
          `Loaded lyrics text for "${record.title}". Run AI Sync or Manual Sync to time it.`
        );
      }
    },
    [durationMs, pushUndo, showNotice]
  );

  const handleDeleteSavedLyrics = useCallback(
    (id: string) => {
      setSavedLyrics((prev) => prev.filter((item) => item.id !== id));
      showNotice("info", "Removed saved lyrics from library.");
    },
    [showNotice]
  );

  const handleUpdateLineTiming = useCallback(
    (lineId: string, startMs: number, endMs: number, status?: SyncStatus) => {
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) =>
            l.id === lineId
              ? { ...rescaleLineWords(l, startMs, endMs), syncStatus: status ?? "manual" }
              : l
          ),
        }))
      );
    },
    []
  );

  const handleSelectLineWithWordReset = useCallback((lineId: string) => {
    setSelectedLineId(lineId);
    setSelectedWordIndex(0);
  }, []);

  const handleSyncModeChange = useCallback(
    (mode: SyncMode) => {
      setSyncMode(mode);
      if (mode === "manual") {
        setIsTapSyncActive(false);
        if (!hasEnteredManualOnce) {
          setHasEnteredManualOnce(true);
          setMixer((prev) => ({ ...prev, playbackRate: 0.5 }));
          preReviewSpeedRef.current = 0.5;
        }
        if (!selectedLineId && flatLines.length > 0) {
          setSelectedLineId(flatLines[0].id);
          setSelectedWordIndex(0);
        }
      } else if (isReviewing) {
        setIsReviewing(false);
        setMixer((prev) => ({ ...prev, playbackRate: preReviewSpeedRef.current || 1 }));
      }
    },
    [hasEnteredManualOnce, selectedLineId, flatLines, isReviewing]
  );

  const handleUpdateWordTiming = useCallback(
    (lineId: string, wordIdx: number, startMs: number, endMs: number) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            if (l.id !== lineId) return l;
            const nextWords = l.words.map((w, i) => {
              if (i === wordIdx) {
                return {
                  ...w,
                  startMs: Math.max(0, Math.round(startMs)),
                  endMs: Math.max(Math.round(startMs) + 40, Math.round(endMs)),
                  syncStatus: "manual" as const,
                };
              }
              return w;
            });
            const minS = nextWords.length > 0 ? Math.min(l.startMs, nextWords[0].startMs) : startMs;
            const maxE = nextWords.length > 0 ? Math.max(l.endMs, nextWords[nextWords.length - 1].endMs) : endMs;
            return {
              ...l,
              startMs: minS,
              endMs: Math.max(minS + 200, maxE),
              words: nextWords,
              timingPrecision: "word" as const,
              syncStatus: "manual" as const,
            };
          }),
        }))
      );
    },
    [pushUndo]
  );

  const handleStampCurrent = useCallback(() => {
    if (!hasAudio || flatLines.length === 0) return;
    const nowMs = Math.max(0, Math.min(durationMs || 999999, Math.round(currentTimeMsRef.current)));
    const idx = flatLines.findIndex((l) => l.id === selectedLineId);
    const activeIdx = idx >= 0 ? idx : 0;
    const target = flatLines[activeIdx];
    const prevLine = activeIdx > 0 ? flatLines[activeIdx - 1] : null;
    if (!target) return;

    pushUndo();

    if (manualGranularity === "word" && target.words.length > 0) {
      const wIdx = Math.max(0, Math.min(target.words.length - 1, selectedWordIndex));
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            if (l.id !== target.id) return l;
            const words = l.words.map((w, i) => {
              if (i === wIdx - 1 && nowMs > w.startMs + 40) {
                return { ...w, endMs: Math.max(w.startMs + 40, nowMs - 15) };
              }
              if (i === wIdx) {
                return {
                  ...w,
                  startMs: nowMs,
                  endMs: Math.max(nowMs + 180, w.endMs > nowMs + 60 ? w.endMs : nowMs + 400),
                  syncStatus: "manual" as const,
                };
              }
              return w;
            });
            const nextStart = wIdx === 0 ? nowMs : Math.min(l.startMs, nowMs);
            const nextEnd = Math.max(l.endMs, words[wIdx].endMs, nextStart + 250);
            return {
              ...l,
              startMs: nextStart,
              endMs: nextEnd,
              words,
              timingPrecision: "word" as const,
              syncStatus: "manual" as const,
            };
          }),
        }))
      );
      if (autoAdvance) {
        if (wIdx + 1 < target.words.length) {
          setSelectedWordIndex(wIdx + 1);
        } else if (activeIdx + 1 < flatLines.length) {
          setSelectedLineId(flatLines[activeIdx + 1].id);
          setSelectedWordIndex(0);
        }
      }
    } else {
      // Only reuse an existing end timestamp if it is reasonably close to the new tap;
      // otherwise tapping over a badly placed AI timestamp would stretch the line across the song.
      const reuseExistingEnd =
        getLineSyncStatus(target) !== "unsynced" &&
        target.endMs > nowMs + 400 &&
        target.endMs - nowMs <= 10000 &&
        Math.abs(target.startMs - nowMs) <= 8000;
      const estEnd = Math.min(
        durationMs || nowMs + 3200,
        reuseExistingEnd ? target.endMs : nowMs + 3200
      );
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            if (
              prevLine &&
              l.id === prevLine.id &&
              getLineSyncStatus(l) !== "unsynced" &&
              nowMs > l.startMs + 200 &&
              l.endMs > nowMs - 30
            ) {
              return {
                ...rescaleLineWords(l, l.startMs, Math.max(l.startMs + 200, nowMs - 40)),
                syncStatus: l.syncStatus ?? "manual",
              };
            }
            if (l.id === target.id) {
              return {
                ...rescaleLineWords(l, nowMs, Math.max(nowMs + 400, estEnd)),
                syncStatus: "manual" as const,
              };
            }
            return l;
          }),
        }))
      );
      if (autoAdvance && activeIdx + 1 < flatLines.length) {
        setSelectedLineId(flatLines[activeIdx + 1].id);
        setSelectedWordIndex(0);
      } else {
        setSelectedLineId(target.id);
      }
    }

    if (pauseAfterStamp) pausePlayback();
  }, [
    hasAudio,
    durationMs,
    flatLines,
    selectedLineId,
    selectedWordIndex,
    manualGranularity,
    autoAdvance,
    pauseAfterStamp,
    pushUndo,
    pausePlayback,
  ]);

  const handleEndCurrentLine = useCallback(() => {
    if (!hasAudio || flatLines.length === 0) return;
    const nowMs = Math.max(0, Math.min(durationMs || 999999, Math.round(currentTimeMsRef.current)));
    const idx = flatLines.findIndex((l) => l.id === selectedLineId);
    const activeIdx = idx >= 0 ? idx : 0;
    const current = flatLines[activeIdx];
    const prev = activeIdx > 0 ? flatLines[activeIdx - 1] : null;
    // When auto-advance moved to the next (unsynced or later) line, E closes the previous line for interludes.
    const usePrev =
      prev &&
      getLineSyncStatus(prev) !== "unsynced" &&
      nowMs > prev.startMs + 250 &&
      (!current || getLineSyncStatus(current) === "unsynced" || current.startMs > nowMs - 100);
    const target = usePrev ? prev : current;
    if (!target || nowMs <= target.startMs + 200) {
      showNotice("info", "Play past the line's start time before marking its end.");
      return;
    }
    pushUndo();
    setStanzas((prevStanzas) =>
      prevStanzas.map((s) => ({
        ...s,
        lines: s.lines.map((l) =>
          l.id === target.id
            ? {
                ...rescaleLineWords(l, l.startMs, Math.min(durationMs || nowMs, nowMs)),
                syncStatus: "manual" as const,
              }
            : l
        ),
      }))
    );
    showNotice("success", `Marked end at ${(nowMs / 1000).toFixed(1)}s — interlude gap preserved.`);
  }, [hasAudio, durationMs, flatLines, selectedLineId, pushUndo, showNotice]);

  const handleStepBackRetap = useCallback(() => {
    if (flatLines.length === 0) return;
    const idx = flatLines.findIndex((l) => l.id === selectedLineId);
    const targetIdx = idx > 0 ? idx - 1 : 0;
    const target = flatLines[targetIdx];
    setSelectedLineId(target.id);
    setSelectedWordIndex(0);
    if (hasAudio) {
      const targetMs =
        getLineSyncStatus(target) !== "unsynced" && target.startMs > 0
          ? Math.max(0, target.startMs - 1500)
          : Math.max(0, currentTimeMsRef.current - 2000);
      handleSeekMs(targetMs);
    }
  }, [flatLines, selectedLineId, hasAudio, handleSeekMs]);

  const handleNudgeSelected = useCallback(
    (deltaMs: number) => {
      if (!selectedLineId) return;
      const line = flatLines.find((l) => l.id === selectedLineId);
      if (!line) return;
      pushUndo();
      if (manualGranularity === "word" && line.words[selectedWordIndex]) {
        const w = line.words[selectedWordIndex];
        const ns = Math.max(0, Math.min(durationMs || 999999, w.startMs + deltaMs));
        const ne = Math.max(ns + 40, w.endMs + deltaMs);
        setStanzas((prev) =>
          prev.map((s) => ({
            ...s,
            lines: s.lines.map((l) => {
              if (l.id !== selectedLineId) return l;
              const words = l.words.map((item, i) =>
                i === selectedWordIndex ? { ...item, startMs: ns, endMs: ne, syncStatus: "manual" as const } : item
              );
              return {
                ...l,
                startMs: Math.min(l.startMs, ns),
                endMs: Math.max(l.endMs, ne),
                words,
                timingPrecision: "word" as const,
                syncStatus: "manual" as const,
              };
            }),
          }))
        );
      } else {
        const ns = Math.max(0, Math.min((durationMs || 999999) - 200, line.startMs + deltaMs));
        const ne = Math.max(ns + 200, Math.min(durationMs || 999999, line.endMs + deltaMs));
        setStanzas((prev) =>
          prev.map((s) => ({
            ...s,
            lines: s.lines.map((l) =>
              l.id === selectedLineId
                ? { ...rescaleLineWords(l, ns, ne), syncStatus: "manual" as const }
                : l
            ),
          }))
        );
      }
    },
    [selectedLineId, selectedWordIndex, manualGranularity, flatLines, durationMs, pushUndo]
  );

  const handleSetStartToPlayhead = useCallback(() => {
    if (!selectedLineId) return;
    const nowMs = Math.round(currentTimeMsRef.current);
    const line = flatLines.find((l) => l.id === selectedLineId);
    if (!line) return;
    pushUndo();
    const end = Math.max(nowMs + 250, line.endMs);
    handleUpdateLineTiming(selectedLineId, nowMs, Math.min(durationMs || end, end), "manual");
  }, [selectedLineId, flatLines, durationMs, pushUndo, handleUpdateLineTiming]);

  const handleSetEndToPlayhead = useCallback(() => {
    if (!selectedLineId) return;
    const nowMs = Math.round(currentTimeMsRef.current);
    const line = flatLines.find((l) => l.id === selectedLineId);
    if (!line) return;
    pushUndo();
    const start = Math.min(line.startMs, Math.max(0, nowMs - 250));
    handleUpdateLineTiming(selectedLineId, start, Math.max(start + 250, nowMs), "manual");
  }, [selectedLineId, flatLines, pushUndo, handleUpdateLineTiming]);

  const handleResetLine = useCallback(
    (lineId: string) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) =>
            l.id === lineId
              ? {
                  ...l,
                  startMs: 0,
                  endMs: 0,
                  words: l.words.map((w) => ({ ...w, startMs: 0, endMs: 0, syncStatus: "unsynced" as const })),
                  timingPrecision: "line" as const,
                  syncStatus: "unsynced" as const,
                }
              : l
          ),
        }))
      );
    },
    [pushUndo]
  );

  const handleClearSelectedTimestamp = useCallback(() => {
    if (!selectedLineId) return;
    handleResetLine(selectedLineId);
  }, [selectedLineId, handleResetLine]);

  const handleResetAllTimestamps = useCallback(() => {
    pushUndo();
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) => ({
          ...l,
          startMs: 0,
          endMs: 0,
          words: l.words.map((w) => ({ ...w, startMs: 0, endMs: 0, syncStatus: "unsynced" as const })),
          timingPrecision: "line" as const,
          syncStatus: "unsynced" as const,
        })),
      }))
    );
    showNotice("info", "All lyric timestamps reset. Your lyrics text was preserved.");
  }, [pushUndo, showNotice]);

  const handleLoopSelectedLine = useCallback(() => {
    const line = flatLines.find((l) => l.id === selectedLineId);
    if (!line || !hasAudio) return;
    const start = Math.max(0, (line.endMs > line.startMs ? line.startMs : currentTimeMsRef.current) - 1000);
    const end = Math.min(
      durationMs || start + 4000,
      (line.endMs > line.startMs ? line.endMs : start + 2500) + 1000
    );
    if (end <= start + 150) return;
    setLoopStartMs(Math.round(start));
    setLoopEndMs(Math.round(end));
    setLoopEnabled(true);
    handleSeekMs(start);
  }, [flatLines, selectedLineId, hasAudio, durationMs, handleSeekMs]);

  const handleToggleReviewSync = useCallback(() => {
    if (!isReviewing) {
      preReviewSpeedRef.current = mixer.playbackRate;
      setIsReviewing(true);
      setMixer((prev) => ({ ...prev, playbackRate: 1 }));
      if (!isPlayingRef.current && instBufferRef.current) {
        startPlaybackFrom(currentTimeMsRef.current >= durationMs - 80 ? 0 : currentTimeMsRef.current);
      }
    } else {
      setIsReviewing(false);
      setMixer((prev) => ({ ...prev, playbackRate: preReviewSpeedRef.current || 0.5 }));
    }
  }, [isReviewing, mixer.playbackRate, durationMs, startPlaybackFrom]);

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

  const handleOffsetFromSelectedMs = useCallback(
    (offsetMs: number) => {
      if (!selectedLineId) return;
      const startIdx = flatLines.findIndex((l) => l.id === selectedLineId);
      if (startIdx < 0) return;
      const targetIds = new Set(flatLines.slice(startIdx).map((l) => l.id));
      const maxEnd = durationMs || 999999;
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            if (!targetIds.has(l.id)) return l;
            if (getLineSyncStatus(l) === "unsynced") return l;
            const ns = Math.max(0, Math.min(maxEnd - 250, l.startMs + offsetMs));
            const ne = Math.max(ns + 250, Math.min(maxEnd, l.endMs + offsetMs));
            return {
              ...rescaleLineWords(l, ns, ne),
              syncStatus: "manual" as const,
            };
          }),
        }))
      );
    },
    [selectedLineId, flatLines, durationMs, pushUndo]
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

  const handleDeleteStanza = useCallback(
    (stanzaId: string) => {
      pushUndo();
      setStanzas((prev) => {
        const target = prev.find((s) => s.id === stanzaId);
        if (target && selectedLineId && target.lines.some((l) => l.id === selectedLineId)) {
          setSelectedLineId(null);
        }
        return prev.filter((s) => s.id !== stanzaId);
      });
      showNotice("info", "Stanza deleted. Click Undo to restore it.");
    },
    [pushUndo, selectedLineId, showNotice]
  );

  const handleUpdateLineStyle = useCallback(
    (
      lineId: string,
      patch: Partial<Pick<LyricLine, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
    ) => {
      pushUndo();
      setStanzas((prev) =>
        prev.map((s) => ({
          ...s,
          lines: s.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
        }))
      );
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

  // Undo / Redo Execution (atomic & StrictMode-safe)
  const handleUndo = useCallback(() => {
    const past = historyPastRef.current;
    if (past.length === 0) return;
    const last = past[past.length - 1];
    const cur = snapshotRef.current;
    const currentSnap: SnapshotState = {
      stanzas: structuredClone(cur.stanzas),
      style: structuredClone(cur.style),
      branding: structuredClone(cur.branding),
      overlays: structuredClone(cur.overlays),
    };
    const nextPast = past.slice(0, -1);
    const nextFuture = [currentSnap, ...historyFutureRef.current.slice(0, 29)];
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    setHistoryPast(nextPast);
    setHistoryFuture(nextFuture);
    setStanzas(last.stanzas);
    setStyle(last.style);
    setBranding(last.branding);
    setOverlays(last.overlays);
    setSaveStatus("unsaved");
  }, []);

  const handleRedo = useCallback(() => {
    const future = historyFutureRef.current;
    if (future.length === 0) return;
    const next = future[0];
    const cur = snapshotRef.current;
    const currentSnap: SnapshotState = {
      stanzas: structuredClone(cur.stanzas),
      style: structuredClone(cur.style),
      branding: structuredClone(cur.branding),
      overlays: structuredClone(cur.overlays),
    };
    const nextPast = [...historyPastRef.current.slice(-29), currentSnap];
    const nextFuture = future.slice(1);
    historyPastRef.current = nextPast;
    historyFutureRef.current = nextFuture;
    setHistoryPast(nextPast);
    setHistoryFuture(nextFuture);
    setStanzas(next.stanzas);
    setStyle(next.style);
    setBranding(next.branding);
    setOverlays(next.overlays);
    setSaveStatus("unsaved");
  }, []);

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
        if (isFullscreenPreview) {
          setIsFullscreenPreview(false);
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
          return;
        }
        if (loopEnabledRef.current) {
          setLoopEnabled(false);
          return;
        }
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
      } else if (e.key === "Delete" || (e.key === "Backspace" && syncMode !== "manual")) {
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
      } else if (e.key === "Enter" && syncMode === "manual") {
        e.preventDefault();
        handleStampCurrent();
      } else if (!mod && (e.key === "e" || e.key === "E") && syncMode === "manual") {
        e.preventDefault();
        handleEndCurrentLine();
      } else if (!mod && (e.key === "z" || e.key === "Z") && syncMode === "manual") {
        e.preventDefault();
        handleStepBackRetap();
      } else if (e.code === "ArrowUp" && syncMode === "manual" && flatLines.length > 0) {
        e.preventDefault();
        const idx = flatLines.findIndex((l) => l.id === selectedLineId);
        const nextIdx = Math.max(0, (idx >= 0 ? idx : 0) - 1);
        setSelectedLineId(flatLines[nextIdx].id);
        setSelectedWordIndex(0);
      } else if (e.code === "ArrowDown" && syncMode === "manual" && flatLines.length > 0) {
        e.preventDefault();
        const idx = flatLines.findIndex((l) => l.id === selectedLineId);
        const nextIdx = Math.min(flatLines.length - 1, (idx >= 0 ? idx : -1) + 1);
        setSelectedLineId(flatLines[nextIdx].id);
        setSelectedWordIndex(0);
      } else if ((e.key === "s" || e.key === "S") && isTapSyncActive) {
        e.preventDefault();
        handleTapStamp();
      } else if (e.code === "ArrowLeft" && hasAudio) {
        e.preventDefault();
        const step = syncMode === "manual" ? (e.shiftKey ? 5000 : 1000) : e.shiftKey ? 50 : 500;
        handleSeekMs(currentTimeMsRef.current - step);
      } else if (e.code === "Home" && hasAudio) {
        e.preventDefault();
        handleSeekMs(0);
      } else if (!mod && (e.key === "f" || e.key === "F")) {
        e.preventDefault();
        setIsFullscreenPreview((prev) => {
          const next = !prev;
          if (next) stageContainerRef.current?.requestFullscreen?.().catch(() => {});
          else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
          return next;
        });
      } else if (e.code === "ArrowRight" && hasAudio) {
        e.preventDefault();
        const step = syncMode === "manual" ? (e.shiftKey ? 5000 : 1000) : e.shiftKey ? 50 : 500;
        handleSeekMs(currentTimeMsRef.current + step);
      }
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreenPreview(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [
    view,
    hasAudio,
    isFullscreenPreview,
    syncMode,
    flatLines,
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
    handleStampCurrent,
    handleEndCurrentLine,
    handleStepBackRetap,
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
        onFullscreenPreview={() => {
          setIsFullscreenPreview((prev) => {
            const next = !prev;
            if (next) stageContainerRef.current?.requestFullscreen?.().catch(() => {});
            else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
            return next;
          });
        }}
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
              assignBufferToElement(bgmElRef, bgmUrlRef, null);
              setBgmName(null);
            }}
            onCreateBedFromMp3={handleCreateBedFromMp3}
            isCreatingBed={isCreatingBed}
            onDownloadBedWav={handleDownloadBedWav}
            onNormalizeAudio={handleNormalizeAudio}
            onDetectSilence={handleDetectSilence}
            silenceSummary={silenceSummary}
            onOpenStemStudio={handleOpenStemStudio}
            hasFiveStems={Boolean(fiveStemsRef.current)}
            fiveStemMixer={fiveStemMixer}
            songTitle={songTitle}
            songArtist={songArtist}
            onSongTitleChange={setSongTitle}
            onSongArtistChange={setSongArtist}
            rawLyrics={rawLyrics}
            onRawLyricsChange={setRawLyrics}
            onImportLyricsFile={handleImportLyricsFile}
            onAutoDistribute={handleAutoDistribute}
            savedLyrics={savedLyrics}
            onSaveCurrentLyrics={handleSaveCurrentLyrics}
            onLoadSavedLyrics={handleLoadSavedLyrics}
            onDeleteSavedLyrics={handleDeleteSavedLyrics}
            onAiSyncLyrics={() => void handleAiSyncLyrics(false)}
            onAiTranscribe={handleAiTranscribe}
            isSyncing={isSyncing}
            isTranscribing={isTranscribing}
            syncMode={syncMode}
            onSyncModeChange={handleSyncModeChange}
            preserveManualOnAi={preserveManualOnAi}
            onPreserveManualOnAiChange={setPreserveManualOnAi}
            stanzas={stanzas}
            selectedLineId={selectedLineId}
            onSelectLine={handleSelectLineWithWordReset}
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
            onUpdateStanzaStyle={(stanzaId, patch, clearLineOverrides) => {
              pushUndo();
              setStanzas((prev) =>
                prev.map((s) => {
                  if (s.id !== stanzaId) return s;
                  return {
                    ...s,
                    ...patch,
                    lines: clearLineOverrides
                      ? s.lines.map((l) => ({
                          ...l,
                          singerRole: undefined,
                          activeColor: undefined,
                          inactiveColor: undefined,
                          fontFamily: undefined,
                        }))
                      : s.lines,
                  };
                })
              );
            }}
            onUpdateLineStyle={handleUpdateLineStyle}
            onDeleteStanza={handleDeleteStanza}
            onUpdateStanzaLabel={(stanzaId, label) =>
              setStanzas((prev) => prev.map((s) => (s.id === stanzaId ? { ...s, label } : s)))
            }
            canUndo={historyPast.length > 0}
            canRedo={historyFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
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
          waveformPeaks={waveformPeaks}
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
          onPlaybackRateChange={(rate) => {
            if (isReviewing) setIsReviewing(false);
            setMixer((prev) => ({ ...prev, playbackRate: rate }));
          }}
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
          isFullscreen={isFullscreenPreview}
          onToggleFullscreen={() => {
            setIsFullscreenPreview((prev) => {
              const next = !prev;
              if (next) stageContainerRef.current?.requestFullscreen?.().catch(() => {});
              else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
              return next;
            });
          }}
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
          selectedLineContext={selectedLineContext}
          onUpdateLineStyle={handleUpdateLineStyle}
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

      {/* F. Resizable Multitrack Timeline OR Manual Sync Workspace */}
      {syncMode === "manual" ? (
        <ManualSyncWorkspace
          hasAudio={hasAudio}
          isPlaying={isPlaying}
          durationMs={durationMs}
          currentTimeMs={currentTimeMs}
          waveformPeaks={waveformPeaks}
          stanzas={stanzas}
          syncMode={syncMode}
          onSyncModeChange={handleSyncModeChange}
          granularity={manualGranularity}
          onGranularityChange={(g) => {
            setManualGranularity(g);
            setSelectedWordIndex(0);
          }}
          selectedLineId={selectedLineId}
          onSelectLine={handleSelectLineWithWordReset}
          selectedWordIndex={selectedWordIndex}
          onSelectWordIndex={setSelectedWordIndex}
          playbackRate={mixer.playbackRate}
          onPlaybackRateChange={(rate) => {
            if (isReviewing) setIsReviewing(false);
            setMixer((prev) => ({ ...prev, playbackRate: rate }));
          }}
          isReviewing={isReviewing}
          onToggleReviewSync={handleToggleReviewSync}
          autoAdvance={autoAdvance}
          onAutoAdvanceChange={setAutoAdvance}
          pauseAfterStamp={pauseAfterStamp}
          onPauseAfterStampChange={setPauseAfterStamp}
          preserveManualOnAi={preserveManualOnAi}
          onPreserveManualOnAiChange={setPreserveManualOnAi}
          loopEnabled={loopEnabled}
          loopStartMs={loopStartMs}
          loopEndMs={loopEndMs}
          onSetLoopStart={(ms) => {
            const clamped = Math.max(0, Math.min(durationMs || 999999, Math.round(ms)));
            setLoopStartMs(clamped);
            if (loopEndMs <= clamped + 100) {
              setLoopEndMs(Math.min(durationMs || clamped + 3000, clamped + 3000));
            }
          }}
          onSetLoopEnd={(ms) => {
            const clamped = Math.max(0, Math.min(durationMs || 999999, Math.round(ms)));
            setLoopEndMs(clamped);
            if (clamped > loopStartMs + 100) setLoopEnabled(true);
          }}
          onToggleLoop={() => {
            if (!loopEnabled && loopEndMs <= loopStartMs + 100) {
              handleLoopSelectedLine();
            } else {
              setLoopEnabled((v) => !v);
            }
          }}
          onClearLoop={() => {
            setLoopEnabled(false);
            setLoopStartMs(0);
            setLoopEndMs(0);
          }}
          onLoopSelectedLine={handleLoopSelectedLine}
          onTogglePlay={handleTogglePlay}
          onSeekMs={handleSeekMs}
          onStampCurrent={handleStampCurrent}
          onEndCurrentLine={handleEndCurrentLine}
          onStepBackRetap={handleStepBackRetap}
          onUpdateLineText={(lineId, text) => {
            pushUndo();
            setStanzas((prev) =>
              prev.map((s) => ({
                ...s,
                lines: s.lines.map((l) =>
                  l.id === lineId
                    ? { ...l, text, words: buildWordsForLine(text, l.startMs, l.endMs) }
                    : l
                ),
              }))
            );
          }}
          onUpdateLineTiming={handleUpdateLineTiming}
          onUpdateWordTiming={handleUpdateWordTiming}
          style={style}
          onUpdateLineStyle={handleUpdateLineStyle}
          onNudgeSelected={handleNudgeSelected}
          onSetStartToPlayhead={handleSetStartToPlayhead}
          onSetEndToPlayhead={handleSetEndToPlayhead}
          onClearSelectedTimestamp={handleClearSelectedTimestamp}
          onResetLine={handleResetLine}
          onResetAllTimestamps={handleResetAllTimestamps}
          onDeleteLine={handleDeleteLine}
          onGlobalOffsetMs={handleGlobalOffsetMs}
          onOffsetFromSelectedMs={handleOffsetFromSelectedMs}
          onRunAiSync={(onlySelected) => void handleAiSyncLyrics(Boolean(onlySelected))}
          isAiSyncing={isSyncing}
          canUndo={historyPast.length > 0}
          canRedo={historyFuture.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSaveApply={() => {
            persistCurrentProject();
            showNotice("success", "Manual sync timestamps saved and applied to preview & export.");
          }}
        />
      ) : (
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
          onSelectLine={handleSelectLineWithWordReset}
          onSelectOverlay={setSelectedOverlayId}
          onSelectElement={setSelectedElement}
          onSeekMs={handleSeekMs}
          onUpdateLineTiming={handleUpdateLineTiming}
        />
      )}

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

      <StemStudioModal
        open={isStemStudioOpen}
        onClose={() => setIsStemStudioOpen(false)}
        songTitle={songTitle}
        audioFileName={audioFileName}
        durationMs={durationMs}
        separationMode={separationMode === "original" ? "adaptive_spectral" : separationMode}
        onChangeSeparationMode={(mode) => {
          void runFiveStemSeparation(mode, fiveStemMixer.hiFi);
        }}
        fiveStems={fiveStemsRef.current}
        fiveStemsVersion={fiveStemsVersion}
        isSeparating={isSeparatingFiveStems}
        progress={fiveStemProgress}
        stage={fiveStemStage}
        mixerState={fiveStemMixer}
        onMixerStateChange={setFiveStemMixer}
        onToggleHiFi={(hiFi) => {
          setFiveStemMixer((prev) => ({ ...prev, hiFi }));
          void runFiveStemSeparation(separationMode, hiFi);
        }}
        onApplyMix={handleApplyFiveStemMix}
        onDownloadStemWav={handleDownloadSingleStem}
        monoFallback={monoFallback}
      />
    </div>
  );
}
