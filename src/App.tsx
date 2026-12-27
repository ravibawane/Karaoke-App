import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { InspectorPanel } from "./components/InspectorPanel";
import { PreviewStage } from "./components/PreviewStage";
import { TimelineEditor } from "./components/TimelineEditor";
import { TopBar } from "./components/TopBar";
import {
  computeWaveformPeaks,
  createDemoProject,
  encodeWavBlob,
  separateAudioStems,
} from "./lib/audioSeparation";
import {
  buildWordsForLine,
  distributeLyricsToStanzas,
  exportToLRC,
  exportToSRT,
  exportToVTT,
  flattenLines,
  rescaleLineWords,
  stanzasToRawText,
  uid,
} from "./lib/timeFormat";
import {
  exportKaraokeVideo,
  exportMixedWav,
  selectSupportedVideoMime,
  triggerDownload,
} from "./lib/videoExporter";
import {
  DEFAULT_EXPORT,
  DEFAULT_MIXER,
  DEFAULT_STYLE,
  GENERATED_BACKDROPS,
  SEPARATION_MODES,
  type ExportSettings,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
  type SeparationMode,
  type SingerStylePreset,
  type StudioTab,
} from "./types/karaoke";

interface Notice {
  kind: "info" | "success" | "error";
  text: string;
}

const STYLE_STORAGE_KEY = "cadence_studio_style_v1";
const THEME_STORAGE_KEY = "cadence_studio_theme_v1";

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export default function App() {
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" ? "light" : "dark";
  });

  const [activeTab, setActiveTab] = useState<StudioTab>("edit");
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [rawLyrics, setRawLyrics] = useState("");
  const [stanzas, setStanzas] = useState<LyricStanza[]>([]);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);

  const [style, setStyle] = useState<LyricStyle>(() => {
    try {
      const saved = localStorage.getItem(STYLE_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_STYLE,
          ...parsed,
          singerPresets: {
            male: { ...DEFAULT_STYLE.singerPresets.male, ...(parsed?.singerPresets?.male ?? {}) },
            female: { ...DEFAULT_STYLE.singerPresets.female, ...(parsed?.singerPresets?.female ?? {}) },
            duet: { ...DEFAULT_STYLE.singerPresets.duet, ...(parsed?.singerPresets?.duet ?? {}) },
          },
        };
      }
    } catch {
      // ignore malformed storage
    }
    return DEFAULT_STYLE;
  });
  const [mixer, setMixer] = useState<MixerSettings>(DEFAULT_MIXER);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(DEFAULT_EXPORT);

  // Audio Buffers & Stem State
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioFileBlob, setAudioFileBlob] = useState<{ base64: string; mimeType: string } | null>(
    null
  );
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

  // AI / Export Progress
  const [isSyncing, setIsSyncing] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);

  // Playback & Tap-to-Sync
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isTapSyncActive, setIsTapSyncActive] = useState(false);
  const [tapCursor, setTapCursor] = useState(0);

  // Backdrop Media Elements
  const [backdropImage, setBackdropImage] = useState<HTMLImageElement | null>(null);
  const [backdropVideo, setBackdropVideo] = useState<HTMLVideoElement | null>(null);
  const [customBackdropName, setCustomBackdropName] = useState<string | null>(null);
  const customBackdropUrlRef = useRef<string | null>(null);

  // Audio Graph Refs
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const originalBufferRef = useRef<AudioBuffer | null>(null);
  const instBufferRef = useRef<AudioBuffer | null>(null);
  const vocalBufferRef = useRef<AudioBuffer | null>(null);
  const bgmBufferRef = useRef<AudioBuffer | null>(null);
  const stemCacheRef = useRef<Map<SeparationMode, { instrumental: AudioBuffer; vocalGuide: AudioBuffer }>>(
    new Map()
  );

  // Active playback node refs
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

  const showNotice = useCallback((kind: Notice["kind"], text: string) => {
    setNotice({ kind, text });
  }, []);

  // Auto-dismiss non-error notices gently
  useEffect(() => {
    if (!notice || notice.kind === "error") return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Persist user style preferences (excluding blob-only custom media types)
  useEffect(() => {
    const safeStyle = {
      ...style,
      backgroundType:
        style.backgroundType === "custom_image" || style.backgroundType === "custom_video"
          ? "preset"
          : style.backgroundType,
    };
    try {
      localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(safeStyle));
    } catch {
      // ignore quota
    }
  }, [style]);

  // Load selected generated backdrop image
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

  // Ensure AudioContext graph exists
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

  // Live gain updates (zero-glitch real-time fader adjustments during playback!)
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    instGainRef.current?.gain.setTargetAtTime(
      mixer.instrumentalMuted || mixer.vocalSolo ? 0 : mixer.instrumentalVolume,
      now,
      0.015
    );
    vocalGainRef.current?.gain.setTargetAtTime(
      mixer.vocalSolo ? 1.0 : mixer.guideVocalPercent / 100,
      now,
      0.015
    );
    bgmGainRef.current?.gain.setTargetAtTime(
      mixer.bgmMuted || mixer.vocalSolo ? 0 : mixer.bgmVolume,
      now,
      0.02
    );
    masterGainRef.current?.gain.setTargetAtTime(mixer.masterVolume, now, 0.015);
  }, [mixer]);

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
    if (backdropVideo) {
      backdropVideo.pause();
    }
  }, [backdropVideo]);

  const startPlaybackFrom = useCallback(
    (startMs: number) => {
      const inst = instBufferRef.current;
      const vocal = vocalBufferRef.current;
      if (!inst || !vocal) return;

      const ctx = ensureAudioGraph();
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      stopActiveSources();

      const offsetSec = Math.max(0, Math.min(inst.duration - 0.05, startMs / 1000));
      const startAt = ctx.currentTime + 0.01;

      const instSrc = ctx.createBufferSource();
      instSrc.buffer = inst;
      instSrc.connect(instGainRef.current!);

      const vocSrc = ctx.createBufferSource();
      vocSrc.buffer = vocal;
      vocSrc.connect(vocalGainRef.current!);

      instSrc.start(startAt, offsetSec);
      vocSrc.start(startAt, offsetSec);
      instSourceRef.current = instSrc;
      vocalSourceRef.current = vocSrc;

      // Optional background music bed synchronized with offset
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
    [ensureAudioGraph, stopActiveSources, mixer.bgmOffsetMs, mixer.bgmLoop, backdropVideo, style.backgroundType]
  );

  const pausePlayback = useCallback(() => {
    stopActiveSources();
    isPlayingRef.current = false;
    setIsPlaying(false);
  }, [stopActiveSources]);

  const handleTogglePlay = useCallback(() => {
    if (!hasAudio) return;
    if (isPlayingRef.current) {
      pausePlayback();
    } else {
      const start = currentTimeMsRef.current >= durationMs - 80 ? 0 : currentTimeMsRef.current;
      startPlaybackFrom(start);
    }
  }, [hasAudio, durationMs, pausePlayback, startPlaybackFrom]);

  const handleSeekMs = useCallback(
    (ms: number) => {
      const clamped = Math.max(0, Math.min(durationMs || 0, Math.round(ms)));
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

  // Precise RAF clock bound to AudioContext.currentTime (zero lyric drift!)
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      if (isPlayingRef.current && audioCtxRef.current) {
        const elapsedSec = audioCtxRef.current.currentTime - playStartedAtCtxRef.current;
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
  }, [durationMs, pausePlayback]);

  // Run vocal separation mode (cached per mode for instant A/B comparison!)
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
        showNotice("success", `Instrumental ready using ${SEPARATION_MODES.find((m) => m.id === mode)?.name}.`);
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Audio separation failed.");
      } finally {
        setIsSeparating(false);
      }
    },
    [pausePlayback, startPlaybackFrom, showNotice]
  );

  // Handle user uploading MP3 / WAV / M4A track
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
        setDurationMs(Math.round(decoded.duration * 1000));
        setWaveformPeaks(computeWaveformPeaks(decoded, 1600));
        currentTimeMsRef.current = 0;
        setCurrentTimeMs(0);

        // Clean default song title from filename
        const cleanName = file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
        setSongTitle(cleanName || "Untitled Track");
        if (!songArtist) setSongArtist("");

        // Cache base64 payload for Gemini AI Sync/Transcribe (guard size <= 20MB)
        if (file.size <= 20 * 1024 * 1024) {
          setAudioFileBlob({
            base64: arrayBufferToBase64(rawBytes),
            mimeType: file.type || "audio/mp3",
          });
        } else {
          setAudioFileBlob(null);
          showNotice(
            "info",
            "Track loaded locally (file exceeds 20 MB for AI sync; manual Tap-to-Sync and Even Spacing are ready)."
          );
        }

        // Immediately separate using default Adaptive Spectral mode
        await runSeparation(separationMode, decoded);
      } catch {
        showNotice("error", "Could not decode this audio file. Please upload a valid MP3, WAV, or M4A.");
      } finally {
        setIsLoadingAudio(false);
      }
    },
    [ensureAudioGraph, pausePlayback, runSeparation, separationMode, songArtist, showNotice]
  );

  // Load built-in synthesized stereo demo project so user can experience everything immediately
  const handleLoadDemo = useCallback(async () => {
    setIsLoadingAudio(true);
    pausePlayback();
    try {
      const demo = await createDemoProject();
      originalBufferRef.current = demo.audioBuffer;
      stemCacheRef.current.clear();
      setAudioFileName("amber-light-demo.wav");
      setAudioSampleRate(demo.audioBuffer.sampleRate);
      setAudioChannels(demo.audioBuffer.numberOfChannels);
      setDurationMs(Math.round(demo.audioBuffer.duration * 1000));
      setWaveformPeaks(computeWaveformPeaks(demo.audioBuffer, 1400));
      setSongTitle(demo.title);
      setSongArtist(demo.artist);
      setStanzas(demo.stanzas);
      setRawLyrics(stanzasToRawText(demo.stanzas));
      setSelectedLineId(demo.stanzas[0]?.lines[0]?.id ?? null);
      currentTimeMsRef.current = 0;
      setCurrentTimeMs(0);

      // Encode demo WAV base64 so user can even test AI sync if desired
      const wavBlob = encodeWavBlob(demo.audioBuffer);
      const wavBytes = await wavBlob.arrayBuffer();
      setAudioFileBlob({ base64: arrayBufferToBase64(wavBytes), mimeType: "audio/wav" });

      await runSeparation("adaptive_spectral", demo.audioBuffer);
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "Failed to initialize demo track.");
    } finally {
      setIsLoadingAudio(false);
    }
  }, [pausePlayback, runSeparation, showNotice]);

  // Upload Background Music Bed
  const handleUploadBgmFile = useCallback(
    async (file: File) => {
      try {
        const bytes = await file.arrayBuffer();
        const ctx = ensureAudioGraph();
        const decoded = await ctx.decodeAudioData(bytes);
        bgmBufferRef.current = decoded;
        setBgmName(file.name);
        if (isPlayingRef.current) startPlaybackFrom(currentTimeMsRef.current);
        showNotice("success", `Background track "${file.name}" added.`);
      } catch {
        showNotice("error", "Could not decode background music file.");
      }
    },
    [ensureAudioGraph, startPlaybackFrom, showNotice]
  );

  const handleRemoveBgm = useCallback(() => {
    bgmBufferRef.current = null;
    setBgmName(null);
    if (bgmSourceRef.current) {
      try {
        bgmSourceRef.current.stop();
        bgmSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      bgmSourceRef.current = null;
    }
  }, []);

  // Generate a vocal-removed backing bed directly from the uploaded MP3 and load it into the Bed track
  const handleCreateBedFromMp3 = useCallback(
    async (mode: SeparationMode) => {
      const src = originalBufferRef.current;
      if (!src) {
        showNotice("error", "Upload an MP3 or load the demo track first.");
        return;
      }
      setIsCreatingBed(true);
      setSeparationProgress(4);
      setSeparationStage("Removing vocals for bed track...");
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
        const modeName = SEPARATION_MODES.find((m) => m.id === mode)?.name ?? "Bed";
        setBgmName(`${base}-bed-${mode}.wav`);
        setMixer((prev) => ({
          ...prev,
          bgmMuted: false,
          bgmOffsetMs: 0,
          bgmVolume: Math.max(prev.bgmVolume, 0.4),
        }));
        if (isPlayingRef.current) startPlaybackFrom(currentTimeMsRef.current);
        showNotice(
          "success",
          `Vocal-removed bed created using ${modeName}. Loaded into the Bed track and ready to download as WAV.`
        );
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "Could not create bed track.");
      } finally {
        setIsCreatingBed(false);
      }
    },
    [songTitle, startPlaybackFrom, showNotice]
  );

  const handleDownloadBedWav = useCallback(() => {
    if (!bgmBufferRef.current) return;
    const fname = bgmName?.endsWith(".wav") ? bgmName : `${(songTitle || "track").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-bed.wav`;
    triggerDownload(encodeWavBlob(bgmBufferRef.current), fname);
  }, [bgmName, songTitle]);

  // Upload custom background image or looping video
  const handleUploadCustomBackdrop = useCallback(
    (file: File) => {
      if (customBackdropUrlRef.current) {
        URL.revokeObjectURL(customBackdropUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      customBackdropUrlRef.current = url;
      setCustomBackdropName(file.name);

      if (file.type.startsWith("video/")) {
        const vid = document.createElement("video");
        vid.src = url;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.crossOrigin = "anonymous";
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
    },
    []
  );

  // AI Transcribe via Gemini
  const handleAiTranscribe = useCallback(async () => {
    if (!audioFileBlob) {
      showNotice("error", "Please upload an audio track under 20 MB to transcribe.");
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
      showNotice("success", "Lyrics transcribed from audio. Click AI Sync Lyrics to align timing.");
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "Transcription failed.");
    } finally {
      setIsTranscribing(false);
    }
  }, [audioFileBlob, showNotice]);

  // AI Millisecond Lyric Alignment via Gemini
  const handleAiSyncLyrics = useCallback(async () => {
    if (!audioFileBlob) {
      showNotice("error", "Please upload an audio file under 20 MB for AI synchronization.");
      return;
    }
    if (!rawLyrics.trim()) {
      showNotice("error", "Paste or transcribe lyrics first.");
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
          lyrics: rawLyrics,
          durationMs,
          songTitle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || "AI synchronization failed.");

      const mapped: LyricStanza[] = data.stanzas.map((s: { label: string; lines: Array<{ text: string; startMs: number; endMs: number; words?: Array<{ text: string; startMs: number; endMs: number }> }> }) => ({
        id: uid("stanza"),
        label: s.label,
        lines: s.lines.map((l) => ({
          id: uid("line"),
          text: l.text,
          startMs: l.startMs,
          endMs: l.endMs,
          words:
            Array.isArray(l.words) && l.words.length > 0
              ? l.words
              : buildWordsForLine(l.text, l.startMs, l.endMs),
        })),
      }));
      setStanzas(mapped);
      setSelectedLineId(mapped[0]?.lines[0]?.id ?? null);
      showNotice("success", "Lyrics synchronized to the audio track. Fine-tune any millisecond on the timeline.");
    } catch (err) {
      showNotice("error", err instanceof Error ? err.message : "AI sync failed.");
    } finally {
      setIsSyncing(false);
    }
  }, [audioFileBlob, rawLyrics, durationMs, songTitle, showNotice]);

  // Manual even spacing draft
  const handleAutoDistribute = useCallback(() => {
    const next = distributeLyricsToStanzas(rawLyrics, durationMs || 180000);
    if (next.length === 0) return;
    setStanzas(next);
    setSelectedLineId(next[0]?.lines[0]?.id ?? null);
    showNotice("info", "Lyrics evenly distributed into two-stanza groups. Use Tap-to-Sync or drag timeline clips for exact timing.");
  }, [rawLyrics, durationMs, showNotice]);

  // Timeline & Lyric Editing Handlers
  const handleUpdateLineTiming = useCallback((lineId: string, startMs: number, endMs: number) => {
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) => (l.id === lineId ? rescaleLineWords(l, startMs, endMs) : l)),
      }))
    );
  }, []);

  const handleUpdateLineText = useCallback((lineId: string, text: string) => {
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) =>
          l.id === lineId ? { ...l, text, words: buildWordsForLine(text, l.startMs, l.endMs) } : l
        ),
      }))
    );
  }, []);

  const handleDeleteLine = useCallback((lineId: string) => {
    setStanzas((prev) =>
      prev
        .map((s) => ({ ...s, lines: s.lines.filter((l) => l.id !== lineId) }))
        .filter((s) => s.lines.length > 0)
    );
    setSelectedLineId((curr) => (curr === lineId ? null : curr));
  }, []);

  const handleAddLineToStanza = useCallback(
    (stanzaId: string) => {
      setStanzas((prev) =>
        prev.map((s) => {
          if (s.id !== stanzaId) return s;
          const last = s.lines[s.lines.length - 1];
          const startMs = last ? Math.min(Math.max(0, durationMs - 1500), last.endMs + 250) : Math.round(currentTimeMsRef.current);
          const endMs = Math.min(Math.max(startMs + 800, durationMs || startMs + 3000), startMs + 3000);
          const newLine = {
            id: uid("line"),
            text: "New lyric line",
            startMs,
            endMs,
            words: buildWordsForLine("New lyric line", startMs, endMs),
          };
          setSelectedLineId(newLine.id);
          return { ...s, lines: [...s.lines, newLine] };
        })
      );
    },
    [durationMs]
  );

  const handleAddStanza = useCallback(() => {
    const startMs = Math.round(currentTimeMsRef.current);
    const endMs = Math.min(Math.max(startMs + 800, durationMs || startMs + 3000), startMs + 3200);
    const newLine = {
      id: uid("line"),
      text: "New stanza line",
      startMs,
      endMs,
      words: buildWordsForLine("New stanza line", startMs, endMs),
    };
    setStanzas((prev) => [
      ...prev,
      { id: uid("stanza"), label: `Stanza ${prev.length + 1}`, lines: [newLine] },
    ]);
    setSelectedLineId(newLine.id);
  }, [durationMs]);

  const handleUpdateStanzaLabel = useCallback((stanzaId: string, label: string) => {
    setStanzas((prev) => prev.map((s) => (s.id === stanzaId ? { ...s, label } : s)));
  }, []);

  const handleUpdateStanzaStyle = useCallback(
    (
      stanzaId: string,
      patch: Partial<Pick<LyricStanza, "singerRole" | "activeColor" | "inactiveColor" | "fontFamily">>
    ) => {
      setStanzas((prev) => prev.map((s) => (s.id === stanzaId ? { ...s, ...patch } : s)));
    },
    []
  );

  const handleSingerPresetChange = useCallback(
    (role: "male" | "female" | "duet", patch: Partial<SingerStylePreset>) => {
      setStyle((prev) => ({
        ...prev,
        singerPresets: {
          ...prev.singerPresets,
          [role]: { ...prev.singerPresets[role], ...patch },
        },
      }));
    },
    []
  );

  // Tap-to-Sync Stamping
  const handleToggleTapSync = useCallback(() => {
    if (isTapSyncActive) {
      setIsTapSyncActive(false);
    } else {
      setTapCursor(0);
      setIsTapSyncActive(true);
      if (!isPlayingRef.current) startPlaybackFrom(0);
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
      showNotice("success", "All lines stamped. Fine-tune edges on the millisecond timeline.");
    } else {
      setTapCursor((c) => c + 1);
    }
  }, [isTapSyncActive, tapCursor, flatLines, durationMs, showNotice]);

  // Global keyboard shortcuts (Space play/pause, S stamp during Tap-to-Sync, ArrowLeft/Right nudge)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space" && hasAudio) {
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
  }, [hasAudio, isTapSyncActive, handleTogglePlay, handleTapStamp, handleSeekMs]);

  // Live FFT spectrum + stereo RMS reader for Canvas & Transport meter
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

  // Stem & Subtitle Downloads
  const safeSlug = (songTitle || "cadence-karaoke")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const handleDownloadStemWav = useCallback(
    async (which: "instrumental" | "vocal" | "mixed") => {
      if (!instBufferRef.current || !vocalBufferRef.current) return;
      try {
        if (which === "instrumental") {
          triggerDownload(encodeWavBlob(instBufferRef.current), `${safeSlug}-instrumental.wav`);
        } else if (which === "vocal") {
          triggerDownload(encodeWavBlob(vocalBufferRef.current), `${safeSlug}-guide-vocal.wav`);
        } else {
          showNotice("info", "Rendering mixed master WAV...");
          const blob = await exportMixedWav(
            instBufferRef.current,
            vocalBufferRef.current,
            bgmBufferRef.current,
            mixer
          );
          triggerDownload(blob, `${safeSlug}-master-mix.wav`);
        }
      } catch (err) {
        showNotice("error", err instanceof Error ? err.message : "WAV export failed.");
      }
    },
    [mixer, safeSlug, showNotice]
  );

  const handleDownloadSubtitles = useCallback(
    (fmt: "srt" | "vtt" | "lrc") => {
      if (stanzas.length === 0) return;
      const content =
        fmt === "srt"
          ? exportToSRT(stanzas)
          : fmt === "vtt"
          ? exportToVTT(stanzas)
          : exportToLRC(stanzas, songTitle);
      triggerDownload(new Blob([content], { type: "text/plain;charset=utf-8" }), `${safeSlug}.${fmt}`);
    },
    [stanzas, songTitle, safeSlug]
  );

  // High-resolution Video Render Export
  const handleStartExport = useCallback(async () => {
    if (!instBufferRef.current || !vocalBufferRef.current) {
      setActiveTab("edit");
      showNotice("info", "Upload an audio track first before exporting video.");
      return;
    }
    pausePlayback();
    setActiveTab("export");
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
        onProgress: (pct, stage) => {
          setExportProgress(pct);
          setExportStage(stage);
        },
        signal: controller.signal,
      });

      triggerDownload(result.blob, `${safeSlug}-${exportSettings.resolution}.${result.extension}`);
      showNotice("success", `Video exported as ${result.extension.toUpperCase()} (${exportSettings.resolution}).`);
    } catch (err) {
      if (!(err instanceof Error && err.message === "Export cancelled.")) {
        showNotice("error", err instanceof Error ? err.message : "Video export failed.");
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
    safeSlug,
    showNotice,
  ]);

  const detectedMime = useMemo(
    () => selectSupportedVideoMime(exportSettings.preferredFormat),
    [exportSettings.preferredFormat]
  );

  const activeSeparationLabel =
    SEPARATION_MODES.find((m) => m.id === separationMode)?.name ?? "Adaptive Spectral";

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-zinc-50 dark:bg-[#09090B] text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Hidden Global Audio Uploader */}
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

      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportClick={() => {
          if (hasAudio) setActiveTab("export");
          else audioInputRef.current?.click();
        }}
        hasAudio={hasAudio}
        isExporting={isExporting}
      />

      {/* Non-blocking inline toast notice */}
      {notice && (
        <div
          role="status"
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-50 max-w-lg w-[calc(100%-2rem)] flex items-center gap-2.5 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-lg ${
            notice.kind === "error"
              ? "bg-rose-50 dark:bg-rose-950/95 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200"
              : notice.kind === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/95 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-zinc-900 dark:bg-zinc-800 border-zinc-700 text-zinc-100"
          }`}
        >
          {notice.kind === "error" ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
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

      {/* Main Studio Workspace: Preview + Inspector above Millisecond Timeline */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <PreviewStage
            hasAudio={hasAudio}
            isLoadingAudio={isLoadingAudio}
            isPlaying={isPlaying}
            currentTimeMs={currentTimeMs}
            durationMs={durationMs}
            stanzas={stanzas}
            style={style}
            exportSettings={exportSettings}
            songTitle={songTitle}
            songArtist={songArtist}
            backdropImage={backdropImage}
            backdropVideo={backdropVideo}
            getSpectrumData={getSpectrumData}
            onTogglePlay={handleTogglePlay}
            onSeekMs={handleSeekMs}
            onUploadAudioClick={() => audioInputRef.current?.click()}
            onLoadDemo={handleLoadDemo}
            isTapSyncActive={isTapSyncActive}
            onToggleTapSync={handleToggleTapSync}
            onTapStamp={handleTapStamp}
            tapNextLineText={flatLines[tapCursor]?.text ?? null}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            activeSeparationLabel={activeSeparationLabel}
            guideVocalPercent={mixer.guideVocalPercent}
            onSelectFormat={(preset) =>
              setExportSettings((prev) => ({
                ...prev,
                resolution: preset,
                qualityMbps:
                  preset === "1080p"
                    ? 16
                    : preset === "1440p"
                    ? 24
                    : preset === "4k"
                    ? 36
                    : preset === "shorts"
                    ? 14
                    : 12,
              }))
            }
          />

          <TimelineEditor
            hasAudio={hasAudio}
            durationMs={durationMs}
            currentTimeMs={currentTimeMs}
            waveformPeaks={waveformPeaks}
            bgmName={bgmName}
            bgmOffsetMs={mixer.bgmOffsetMs}
            bgmMuted={mixer.bgmMuted}
            stanzas={stanzas}
            style={style}
            selectedLineId={selectedLineId}
            onSelectLine={setSelectedLineId}
            onSeekMs={handleSeekMs}
            onUpdateLineTiming={handleUpdateLineTiming}
          />
        </div>

        <InspectorPanel
          activeTab={activeTab}
          hasAudio={hasAudio}
          audioFileName={audioFileName}
          audioSampleRate={audioSampleRate}
          audioChannels={audioChannels}
          durationMs={durationMs}
          songTitle={songTitle}
          songArtist={songArtist}
          onSongTitleChange={setSongTitle}
          onSongArtistChange={setSongArtist}
          onUploadAudioClick={() => audioInputRef.current?.click()}
          onLoadDemo={handleLoadDemo}
          rawLyrics={rawLyrics}
          onRawLyricsChange={setRawLyrics}
          onAutoDistribute={handleAutoDistribute}
          onAiSyncLyrics={handleAiSyncLyrics}
          onAiTranscribe={handleAiTranscribe}
          isSyncing={isSyncing}
          isTranscribing={isTranscribing}
          stanzas={stanzas}
          selectedLineId={selectedLineId}
          onSelectLine={setSelectedLineId}
          onSeekMs={handleSeekMs}
          onUpdateLineText={handleUpdateLineText}
          onDeleteLine={handleDeleteLine}
          onAddLineToStanza={handleAddLineToStanza}
          onAddStanza={handleAddStanza}
          onUpdateStanzaLabel={handleUpdateStanzaLabel}
          onUpdateStanzaStyle={handleUpdateStanzaStyle}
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
          onRemoveBgm={handleRemoveBgm}
          onCreateBedFromMp3={handleCreateBedFromMp3}
          isCreatingBed={isCreatingBed}
          onDownloadBedWav={handleDownloadBedWav}
          onDownloadStemWav={handleDownloadStemWav}
          style={style}
          onStyleChange={(patch) => setStyle((prev) => ({ ...prev, ...patch }))}
          onSingerPresetChange={handleSingerPresetChange}
          onUploadCustomBackdrop={handleUploadCustomBackdrop}
          customBackdropName={customBackdropName}
          exportSettings={exportSettings}
          onExportSettingsChange={(patch) =>
            setExportSettings((prev) => ({ ...prev, ...patch }))
          }
          isExporting={isExporting}
          exportProgress={exportProgress}
          exportStage={exportStage}
          onStartExport={handleStartExport}
          onCancelExport={() => exportAbortRef.current?.abort()}
          onDownloadSubtitles={handleDownloadSubtitles}
          detectedVideoFormatLabel={detectedMime.extension.toUpperCase()}
        />
      </div>
    </div>
  );
}
