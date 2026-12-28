import { ArrayBufferTarget as Mp4ArrayBufferTarget, Muxer as Mp4Muxer } from "mp4-muxer";
import { ArrayBufferTarget as WebmArrayBufferTarget, Muxer as WebmMuxer } from "webm-muxer";
import {
  getExportDimensions,
  type BrandingSettings,
  type ExportSettings,
  type LyricStanza,
  type LyricStyle,
  type MixerSettings,
  type OverlayTextItem,
  type TrackStates,
} from "../types/karaoke";
import { encodeWavBlob } from "./audioSeparation";
import { renderKaraokeFrame } from "./canvasRenderer";

export interface ExportJobParams {
  instrumentalBuffer: AudioBuffer;
  vocalGuideBuffer: AudioBuffer;
  bgmBuffer: AudioBuffer | null;
  stanzas: LyricStanza[];
  style: LyricStyle;
  mixer: MixerSettings;
  exportSettings: ExportSettings;
  songTitle: string;
  songArtist: string;
  backdropImage: HTMLImageElement | null;
  backdropVideo: HTMLVideoElement | null;
  logoImage?: HTMLImageElement | null;
  branding?: BrandingSettings;
  overlays?: OverlayTextItem[];
  trackStates?: TrackStates;
  onProgress: (progress: number, statusLabel: string) => void;
  signal: AbortSignal;
}

export interface SupportedFormatOption {
  id: "mp4_h264" | "webm_vp9" | "webm_vp8" | "webm";
  label: string;
  mimeType: string;
  extension: "mp4" | "webm";
}

function inferExtensionFromMime(mime: string | undefined, fallback: "mp4" | "webm"): "mp4" | "webm" {
  const lower = (mime || "").toLowerCase();
  if (lower.includes("mp4")) return "mp4";
  if (lower.includes("webm")) return "webm";
  return fallback;
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof AudioEncoder !== "undefined" &&
    typeof AudioData !== "undefined"
  );
}

/**
 * Returns browser-supported export formats.
 * When WebCodecs is available, MP4 (H.264 + AAC) is fully standards-compliant
 * with fast-start indexing and exact constant frame rate timestamps.
 */
export function getSupportedExportFormats(): SupportedFormatOption[] {
  const hasWebCodecs = isWebCodecsSupported();
  if (hasWebCodecs) {
    return [
      {
        id: "mp4_h264",
        label: "MP4 · H.264 + AAC (CFR)",
        mimeType: "video/mp4",
        extension: "mp4",
      },
      {
        id: "webm_vp9",
        label: "WebM · VP9 + Opus (CFR)",
        mimeType: "video/webm",
        extension: "webm",
      },
    ];
  }
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return [{ id: "webm", label: "WebM (Browser Default)", mimeType: "video/webm", extension: "webm" }];
  }
  const list: SupportedFormatOption[] = [];
  if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) {
    list.push({
      id: "webm_vp8",
      label: "WebM · VP8 + Opus",
      mimeType: "video/webm;codecs=vp8,opus",
      extension: "webm",
    });
  }
  if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")) {
    list.push({
      id: "webm_vp9",
      label: "WebM · VP9 + Opus",
      mimeType: "video/webm;codecs=vp9,opus",
      extension: "webm",
    });
  }
  if (MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2")) {
    list.push({
      id: "mp4_h264",
      label: "MP4 · H.264 + AAC",
      mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      extension: "mp4",
    });
  } else if (MediaRecorder.isTypeSupported("video/mp4")) {
    list.push({
      id: "mp4_h264",
      label: "MP4 (Browser Native)",
      mimeType: "video/mp4",
      extension: "mp4",
    });
  }
  if (list.length === 0) {
    list.push({ id: "webm", label: "WebM (Browser Default)", mimeType: "video/webm", extension: "webm" });
  }
  return list;
}

export function selectSupportedVideoMime(preferred: "auto" | "mp4" | "webm"): {
  mimeType: string;
  extension: "mp4" | "webm";
} {
  const formats = getSupportedExportFormats();
  if (preferred === "mp4") {
    const mp4 = formats.find((f) => f.extension === "mp4");
    if (mp4) return { mimeType: mp4.mimeType, extension: "mp4" };
  }
  if (preferred === "webm") {
    const webm = formats.find((f) => f.extension === "webm");
    if (webm) return { mimeType: webm.mimeType, extension: "webm" };
  }
  return { mimeType: formats[0].mimeType, extension: formats[0].extension };
}

function buildRecorderCandidates(preferred: "auto" | "mp4" | "webm"): SupportedFormatOption[] {
  const list: SupportedFormatOption[] = [];
  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) {
      list.push({
        id: "webm_vp8",
        label: "WebM · VP8 + Opus",
        mimeType: "video/webm;codecs=vp8,opus",
        extension: "webm",
      });
    }
    if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")) {
      list.push({
        id: "webm_vp9",
        label: "WebM · VP9 + Opus",
        mimeType: "video/webm;codecs=vp9,opus",
        extension: "webm",
      });
    }
    if (MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2")) {
      list.push({
        id: "mp4_h264",
        label: "MP4 · H.264 + AAC",
        mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        extension: "mp4",
      });
    }
  }
  if (list.length === 0) {
    list.push({ id: "webm", label: "WebM", mimeType: "video/webm", extension: "webm" });
  }
  if (preferred === "mp4") {
    return [...list.filter((f) => f.extension === "mp4"), ...list.filter((f) => f.extension !== "mp4")];
  }
  return [...list.filter((f) => f.extension === "webm"), ...list.filter((f) => f.extension !== "webm")];
}

/**
 * Renders the exact high-res mixed audio track offline (Instrumental + Guide Vocal % + Background Music Bed)
 * respecting trimStartMs, trimEndMs, fadeInSec, fadeOutSec, and trackStates visibility.
 */
export async function renderMixedAudioBuffer(
  instrumental: AudioBuffer,
  vocalGuide: AudioBuffer,
  bgm: AudioBuffer | null,
  mixer: MixerSettings,
  trackStates?: TrackStates,
  targetSampleRate?: number
): Promise<AudioBuffer> {
  const sampleRate = Math.max(8000, targetSampleRate || instrumental.sampleRate || 48000);
  const fullDurSec = Math.max(0.5, instrumental.duration || 0.5);
  const trimStartSec = Math.max(0, Math.min(fullDurSec - 0.5, (mixer.trimStartMs || 0) / 1000));
  const trimEndSec =
    mixer.trimEndMs && mixer.trimEndMs > (mixer.trimStartMs || 0) + 500
      ? Math.min(fullDurSec, mixer.trimEndMs / 1000)
      : fullDurSec;
  const spanSec = Math.max(0.5, trimEndSec - trimStartSec);
  const length = Math.max(Math.floor(sampleRate * 0.5), Math.floor(spanSec * sampleRate));
  const durationSec = length / sampleRate;

  let ctx: OfflineAudioContext;
  try {
    ctx = new OfflineAudioContext(2, length, sampleRate);
  } catch {
    throw new Error("Audio buffer is too large for browser mixing. Try trimming the song length.");
  }

  const master = ctx.createGain();
  const baseMaster = Math.max(0, mixer.masterVolume ?? 1);
  const mFadeIn = Math.max(0, Math.min(durationSec * 0.9, mixer.fadeInSec || 0));
  const mFadeOut = Math.max(0, Math.min(durationSec - mFadeIn, mixer.fadeOutSec || 0));
  if (mFadeIn > 0.05) {
    master.gain.setValueAtTime(0.0001, 0);
    master.gain.linearRampToValueAtTime(Math.max(0.0001, baseMaster), mFadeIn);
  } else {
    master.gain.setValueAtTime(baseMaster, 0);
  }
  if (mFadeOut > 0.05 && durationSec - mFadeOut > mFadeIn) {
    master.gain.setValueAtTime(baseMaster, durationSec - mFadeOut);
    master.gain.linearRampToValueAtTime(0.0001, durationSec);
  }
  master.connect(ctx.destination);

  const audioTrackOn = trackStates ? trackStates.audio.visible : true;
  const bgmTrackOn = trackStates ? trackStates.bgm.visible : true;

  if (audioTrackOn) {
    const instPlayDur = Math.max(0, Math.min(durationSec, instrumental.duration - trimStartSec));
    if (instPlayDur > 0.01) {
      const instGain = ctx.createGain();
      instGain.gain.value = mixer.instrumentalMuted || mixer.vocalSolo ? 0 : mixer.instrumentalVolume;
      const instSrc = ctx.createBufferSource();
      instSrc.buffer = instrumental;
      instSrc.connect(instGain);
      instGain.connect(master);
      instSrc.start(0, trimStartSec, instPlayDur);
    }

    const vocPlayDur = Math.max(0, Math.min(durationSec, vocalGuide.duration - trimStartSec));
    if (vocPlayDur > 0.01) {
      const vocGain = ctx.createGain();
      vocGain.gain.value = mixer.vocalSolo ? 1.0 : mixer.guideVocalPercent / 100;
      const vocSrc = ctx.createBufferSource();
      vocSrc.buffer = vocalGuide;
      vocSrc.connect(vocGain);
      vocGain.connect(master);
      vocSrc.start(0, trimStartSec, vocPlayDur);
    }
  }

  if (bgmTrackOn && bgm && !mixer.bgmMuted && !mixer.vocalSolo && mixer.bgmVolume > 0.001) {
    const startSec = Math.max(0, (mixer.bgmOffsetMs || 0) / 1000);
    if (startSec < durationSec - 0.05) {
      const availSec = durationSec - startSec;
      const fadeIn = Math.max(0.01, Math.min(availSec * 0.5, mixer.bgmFadeInSec || 0.01));
      const fadeOut = Math.max(0.01, Math.min(availSec - fadeIn, mixer.bgmFadeOutSec || 0.01));

      const bgmGain = ctx.createGain();
      bgmGain.gain.setValueAtTime(0.0001, startSec);
      bgmGain.gain.linearRampToValueAtTime(
        Math.max(0.0001, mixer.bgmVolume),
        Math.min(durationSec, startSec + fadeIn)
      );
      if (durationSec - fadeOut > startSec + fadeIn + 0.01) {
        bgmGain.gain.setValueAtTime(mixer.bgmVolume, durationSec - fadeOut);
        bgmGain.gain.linearRampToValueAtTime(0.0001, durationSec);
      }

      const bgmSrc = ctx.createBufferSource();
      bgmSrc.buffer = bgm;
      bgmSrc.loop = Boolean(mixer.bgmLoop);
      bgmSrc.connect(bgmGain);
      bgmGain.connect(master);
      bgmSrc.start(startSec);
      bgmSrc.stop(durationSec);
    }
  }

  try {
    return await ctx.startRendering();
  } catch {
    throw new Error("Offline audio mixing failed. Try closing heavy tabs and exporting again.");
  }
}

export async function exportMixedWav(
  instrumental: AudioBuffer,
  vocalGuide: AudioBuffer,
  bgm: AudioBuffer | null,
  mixer: MixerSettings,
  trackStates?: TrackStates
): Promise<Blob> {
  const mixed = await renderMixedAudioBuffer(instrumental, vocalGuide, bgm, mixer, trackStates);
  return encodeWavBlob(mixed);
}

/**
 * Lightweight deterministic energy/spectrum analyzer over an AudioBuffer
 * so offline WebCodecs exports get crisp, reactive visualizer bars on every frame.
 */
function sampleOfflineSpectrum(
  mixed: AudioBuffer,
  timeSec: number,
  out: Uint8Array,
  prevSmooth: Float32Array
): number {
  const sr = mixed.sampleRate;
  const centerIdx = Math.max(0, Math.min(mixed.length - 1, Math.floor(timeSec * sr)));
  const winSize = 512;
  const start = Math.max(0, centerIdx - winSize / 2);
  const left = mixed.getChannelData(0);
  const right = mixed.numberOfChannels > 1 ? mixed.getChannelData(1) : left;

  const bands = Math.min(64, out.length);
  const step = Math.max(1, Math.floor(winSize / bands));
  let energySum = 0;

  for (let b = 0; b < bands; b++) {
    let acc = 0;
    let diffAcc = 0;
    const base = start + b * step;
    for (let k = 0; k < step && base + k < left.length; k++) {
      const s = 0.5 * (left[base + k] + right[base + k]);
      acc += s * s;
      if (k > 0) {
        const sPrev = 0.5 * (left[base + k - 1] + right[base + k - 1]);
        diffAcc += Math.abs(s - sPrev);
      }
    }
    const rms = Math.sqrt(acc / step);
    const freqBias = b < 12 ? 1.0 : Math.min(1.5, 0.75 + (diffAcc / step) * 3.5);
    const target = Math.min(255, Math.max(0, rms * 560 * freqBias));
    const smoothed = prevSmooth[b] * 0.72 + target * 0.28;
    prevSmooth[b] = smoothed;
    out[b] = Math.round(smoothed);
    if (b < 16) energySum += smoothed;
  }

  for (let b = bands; b < out.length; b++) {
    out[b] = out[bands - 1];
  }

  return Math.min(1, energySum / (16 * 255));
}

interface ResolvedVideoConfig {
  encoderConfig: VideoEncoderConfig;
  muxerCodec: "avc" | "V_VP9" | "V_VP8";
  label: string;
}

async function pickWebCodecsVideoConfig(
  container: "mp4" | "webm",
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<ResolvedVideoConfig | null> {
  const candidates: Array<{ codec: string; muxerCodec: "avc" | "V_VP9" | "V_VP8"; label: string }> =
    container === "mp4"
      ? [
          // High & Main profiles properly cover 1080p60, 1440p60, and 4K60
          { codec: "avc1.640033", muxerCodec: "avc", label: "H.264 High L5.1" },
          { codec: "avc1.64002a", muxerCodec: "avc", label: "H.264 High L4.2" },
          { codec: "avc1.4d0032", muxerCodec: "avc", label: "H.264 Main L5.0" },
          { codec: "avc1.4d002a", muxerCodec: "avc", label: "H.264 Main L4.2" },
          { codec: "avc1.4d0028", muxerCodec: "avc", label: "H.264 Main L4.0" },
          { codec: "avc1.42002a", muxerCodec: "avc", label: "H.264 Baseline L4.2" },
          { codec: "avc1.420028", muxerCodec: "avc", label: "H.264 Baseline L4.0" },
          { codec: "avc1.42001f", muxerCodec: "avc", label: "H.264 Baseline L3.1" },
        ]
      : [
          { codec: "vp09.00.41.08", muxerCodec: "V_VP9", label: "VP9" },
          { codec: "vp09.00.31.08", muxerCodec: "V_VP9", label: "VP9" },
          { codec: "vp8", muxerCodec: "V_VP8", label: "VP8" },
        ];

  for (const cand of candidates) {
    const baseCfg: VideoEncoderConfig = {
      codec: cand.codec,
      width,
      height,
      bitrate,
      framerate: fps,
      ...(cand.muxerCodec === "avc" ? { avc: { format: "avc" as const } } : {}),
      hardwareAcceleration: "no-preference",
      latencyMode: "quality",
    };
    try {
      const support = await VideoEncoder.isConfigSupported(baseCfg);
      if (support.supported && support.config) {
        return { encoderConfig: support.config, muxerCodec: cand.muxerCodec, label: cand.label };
      }
    } catch {
      // retry without latencyMode
    }
    try {
      const fallbackCfg: VideoEncoderConfig = {
        codec: cand.codec,
        width,
        height,
        bitrate,
        framerate: fps,
        ...(cand.muxerCodec === "avc" ? { avc: { format: "avc" as const } } : {}),
      };
      const support = await VideoEncoder.isConfigSupported(fallbackCfg);
      if (support.supported && support.config) {
        return { encoderConfig: support.config, muxerCodec: cand.muxerCodec, label: cand.label };
      }
    } catch {
      // try next codec
    }
  }
  return null;
}

async function pickWebCodecsAudioConfig(
  container: "mp4" | "webm",
  sampleRate: number,
  audioBps: number
): Promise<{ encoderConfig: AudioEncoderConfig; muxerCodec: "aac" | "opus" | "A_OPUS"; frameSize: number } | null> {
  const codec = container === "mp4" ? "mp4a.40.2" : "opus";
  const cfg: AudioEncoderConfig = {
    codec,
    sampleRate,
    numberOfChannels: 2,
    bitrate: Math.max(96_000, Math.min(320_000, audioBps)),
  };
  try {
    const support = await AudioEncoder.isConfigSupported(cfg);
    if (support.supported && support.config) {
      return {
        encoderConfig: support.config,
        muxerCodec: container === "mp4" ? "aac" : "A_OPUS",
        frameSize: container === "mp4" ? 1024 : 960,
      };
    }
  } catch {
    // unsupported
  }
  return null;
}

async function seekVideoElement(video: HTMLVideoElement, targetSec: number): Promise<void> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const wrapped = dur > 0 ? targetSec % dur : targetSec;
  if (Math.abs(video.currentTime - wrapped) < 0.015) return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener("seeked", finish);
      clearTimeout(t);
      resolve();
    };
    const t = setTimeout(finish, 80);
    video.addEventListener("seeked", finish, { once: true });
    try {
      video.currentTime = wrapped;
    } catch {
      finish();
    }
  });
}

async function exportWithWebCodecs(
  params: ExportJobParams,
  mixedBuffer: AudioBuffer,
  evenW: number,
  evenH: number,
  targetFps: number,
  videoBps: number,
  audioBps: number,
  container: "mp4" | "webm"
): Promise<{ blob: Blob; extension: "mp4" | "webm"; mimeType: string } | null> {
  const {
    instrumentalBuffer,
    stanzas,
    style,
    mixer,
    songTitle,
    songArtist,
    backdropImage,
    backdropVideo,
    logoImage,
    branding,
    overlays,
    trackStates,
    onProgress,
    signal,
  } = params;

  const sampleRate = mixedBuffer.sampleRate;
  const videoChoice = await pickWebCodecsVideoConfig(container, evenW, evenH, targetFps, videoBps);
  const audioChoice = await pickWebCodecsAudioConfig(container, sampleRate, audioBps);
  if (!videoChoice || !audioChoice) {
    return null;
  }

  const offscreen = document.createElement("canvas");
  offscreen.width = evenW;
  offscreen.height = evenH;
  const ctx = offscreen.getContext("2d", { alpha: false });
  if (!ctx) return null;

  let encoderError: Error | null = null;

  let mp4Target: Mp4ArrayBufferTarget | null = null;
  let mp4Muxer: Mp4Muxer<Mp4ArrayBufferTarget> | null = null;
  let webmTarget: WebmArrayBufferTarget | null = null;
  let webmMuxer: WebmMuxer<WebmArrayBufferTarget> | null = null;

  if (container === "mp4") {
    mp4Target = new Mp4ArrayBufferTarget();
    mp4Muxer = new Mp4Muxer({
      target: mp4Target,
      video: {
        codec: videoChoice.muxerCodec as "avc",
        width: evenW,
        height: evenH,
        frameRate: targetFps,
      },
      audio: {
        codec: "aac",
        numberOfChannels: 2,
        sampleRate,
      },
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
    });
  } else {
    webmTarget = new WebmArrayBufferTarget();
    webmMuxer = new WebmMuxer({
      target: webmTarget,
      video: {
        codec: videoChoice.muxerCodec as "V_VP9" | "V_VP8",
        width: evenW,
        height: evenH,
        frameRate: targetFps,
      },
      audio: {
        codec: "A_OPUS",
        numberOfChannels: 2,
        sampleRate,
      },
      firstTimestampBehavior: "offset",
    });
  }

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        if (mp4Muxer) mp4Muxer.addVideoChunk(chunk, meta);
        else if (webmMuxer) webmMuxer.addVideoChunk(chunk, meta);
      } catch (e) {
        encoderError = e instanceof Error ? e : new Error("Failed muxing video frame.");
      }
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        if (mp4Muxer) mp4Muxer.addAudioChunk(chunk, meta);
        else if (webmMuxer) webmMuxer.addAudioChunk(chunk, meta);
      } catch (e) {
        encoderError = e instanceof Error ? e : new Error("Failed muxing audio chunk.");
      }
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  try {
    videoEncoder.configure(videoChoice.encoderConfig);
    audioEncoder.configure(audioChoice.encoderConfig);
  } catch {
    try {
      videoEncoder.close();
      audioEncoder.close();
    } catch {
      // ignore
    }
    return null;
  }

  const cleanupEncoders = () => {
    try {
      if (videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder.state !== "closed") audioEncoder.close();
    } catch {
      // ignore
    }
  };

  try {
    const trimOffsetMs = Math.max(0, mixer.trimStartMs || 0);
    const durationSec = Math.max(0.5, mixedBuffer.duration);
    const totalFrames = Math.max(1, Math.ceil(durationSec * targetFps));
    const frameDurUs = Math.round(1_000_000 / targetFps);

    // 1. Encode entire audio stream offline with exact monotonic timestamps
    onProgress(5, `Encoding audio (${container === "mp4" ? "AAC" : "Opus"})...`);
    const left = mixedBuffer.getChannelData(0);
    const right = mixedBuffer.numberOfChannels > 1 ? mixedBuffer.getChannelData(1) : left;
    const totalSamples = mixedBuffer.length;
    const chunkFrames = audioChoice.frameSize;
    const planarScratch = new Float32Array(chunkFrames * 2);

    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      if (signal.aborted) throw new Error("Export cancelled.");
      if (encoderError) throw encoderError;

      const count = Math.min(chunkFrames, totalSamples - offset);
      const dataBuf = count === chunkFrames ? planarScratch : new Float32Array(count * 2);
      dataBuf.set(left.subarray(offset, offset + count), 0);
      dataBuf.set(right.subarray(offset, offset + count), count);

      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate,
        numberOfFrames: count,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1_000_000) / sampleRate),
        data: dataBuf,
      });
      audioEncoder.encode(audioData);
      audioData.close();

      while (audioEncoder.encodeQueueSize > 32 && !signal.aborted && !encoderError) {
        await new Promise((r) => setTimeout(r, 2));
      }
      if ((offset / chunkFrames) % 80 === 0) {
        const audioPct = 5 + Math.round((offset / totalSamples) * 10);
        onProgress(audioPct, `Encoding audio (${container === "mp4" ? "AAC" : "Opus"})...`);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await audioEncoder.flush();
    if (signal.aborted) throw new Error("Export cancelled.");
    if (encoderError) throw encoderError;

    // 2. Render & encode every video frame at EXACT constant frame rate (CFR)
    const wasVideoPaused = backdropVideo ? backdropVideo.paused : true;
    if (backdropVideo) {
      try {
        backdropVideo.muted = true;
        backdropVideo.pause();
      } catch {
        // ignore
      }
    }

    const spectrum = new Uint8Array(128);
    const prevSmooth = new Float32Array(64);
    let lastPct = -1;
    const isCustomVideo = style.backgroundType === "custom_video" && Boolean(backdropVideo);

    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new Error("Export cancelled.");
      if (encoderError) throw encoderError;

      const frameTimeSec = i / targetFps;
      const elapsedMs = frameTimeSec * 1000;
      const energy = sampleOfflineSpectrum(mixedBuffer, frameTimeSec, spectrum, prevSmooth);

      if (isCustomVideo && backdropVideo) {
        await seekVideoElement(backdropVideo, (trimOffsetMs + elapsedMs) / 1000);
      }

      renderKaraokeFrame(ctx, evenW, evenH, {
        timeMs: trimOffsetMs + elapsedMs,
        durationMs: instrumentalBuffer.duration * 1000,
        stanzas,
        style,
        songTitle,
        songArtist,
        backdropImage,
        backdropVideo,
        logoImage,
        branding,
        overlays,
        trackStates,
        spectrumData: spectrum,
        audioEnergy: energy,
        drawSafeGuides: false,
      });

      const timestampUs = Math.round((i * 1_000_000) / targetFps);
      const frame = new VideoFrame(offscreen, {
        timestamp: timestampUs,
        duration: frameDurUs,
      });
      // Force a keyframe every 1 second for instant seeking and zero freezing
      const isKeyFrame = i % targetFps === 0;
      videoEncoder.encode(frame, { keyFrame: isKeyFrame });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8 && !signal.aborted && !encoderError) {
        await new Promise((r) => setTimeout(r, 3));
      }

      const pct = Math.min(98, Math.round(15 + (i / totalFrames) * 83));
      if (pct !== lastPct || i % 30 === 0) {
        lastPct = pct;
        onProgress(
          pct,
          `Encoding ${container.toUpperCase()} (${videoChoice.label}) · ${evenW}×${evenH} @ ${targetFps}fps · ${i + 1}/${totalFrames}`
        );
      }

      if (i % 4 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (backdropVideo && !wasVideoPaused) {
      backdropVideo.play().catch(() => {});
    }

    onProgress(99, "Finalizing fast-start video container...");
    await videoEncoder.flush();
    if (signal.aborted) throw new Error("Export cancelled.");
    if (encoderError) throw encoderError;

    cleanupEncoders();

    if (mp4Muxer && mp4Target) {
      mp4Muxer.finalize();
      const blob = new Blob([mp4Target.buffer], { type: "video/mp4" });
      if (blob.size === 0) throw new Error("Export produced an empty MP4 file.");
      onProgress(100, "Export complete");
      return { blob, extension: "mp4", mimeType: "video/mp4" };
    }
    if (webmMuxer && webmTarget) {
      webmMuxer.finalize();
      const blob = new Blob([webmTarget.buffer], { type: "video/webm" });
      if (blob.size === 0) throw new Error("Export produced an empty WebM file.");
      onProgress(100, "Export complete");
      return { blob, extension: "webm", mimeType: "video/webm" };
    }
    return null;
  } catch (err) {
    cleanupEncoders();
    throw err;
  }
}

async function exportWithMediaRecorder(
  params: ExportJobParams,
  mixedBuffer: AudioBuffer,
  evenW: number,
  evenH: number,
  targetFps: number,
  videoBps: number,
  audioBps: number
): Promise<{ blob: Blob; extension: "mp4" | "webm"; mimeType: string }> {
  const {
    instrumentalBuffer,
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
    onProgress,
    signal,
  } = params;

  const offscreen = document.createElement("canvas");
  offscreen.width = evenW;
  offscreen.height = evenH;
  offscreen.style.position = "fixed";
  offscreen.style.left = "-10000px";
  offscreen.style.top = "0";
  offscreen.style.width = "2px";
  offscreen.style.height = "2px";
  offscreen.style.opacity = "0.01";
  offscreen.style.pointerEvents = "none";
  offscreen.setAttribute("aria-hidden", "true");
  document.body.appendChild(offscreen);

  const ctx = offscreen.getContext("2d", { alpha: false });
  if (!ctx) {
    offscreen.remove();
    throw new Error("Canvas 2D context unavailable.");
  }

  const audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") {
    await audioCtx.resume().catch(() => {});
  }
  const dest = audioCtx.createMediaStreamDestination();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;
  const spectrum = new Uint8Array(analyser.frequencyBinCount);

  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  analyser.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const audioSrc = audioCtx.createBufferSource();
  audioSrc.buffer = mixedBuffer;
  audioSrc.connect(analyser);
  analyser.connect(dest);

  let canvasStream: MediaStream;
  try {
    canvasStream = offscreen.captureStream(targetFps);
  } catch {
    offscreen.remove();
    audioCtx.close().catch(() => {});
    throw new Error(
      "Could not capture canvas frames. If using an external image, try uploading it locally."
    );
  }

  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const candidates = buildRecorderCandidates(exportSettings.preferredFormat);
  let recorder: MediaRecorder | null = null;
  let chosenMime = "video/webm";
  let chosenExt: "mp4" | "webm" = "webm";

  for (const cand of candidates) {
    try {
      const r = new MediaRecorder(combinedStream, {
        mimeType: cand.mimeType,
        videoBitsPerSecond: videoBps,
        audioBitsPerSecond: audioBps,
      });
      recorder = r;
      chosenMime = r.mimeType || cand.mimeType;
      chosenExt = inferExtensionFromMime(chosenMime, cand.extension);
      break;
    } catch {
      // try next candidate
    }
  }

  if (!recorder) {
    try {
      const r = new MediaRecorder(combinedStream);
      recorder = r;
      chosenMime = r.mimeType || "video/webm";
      chosenExt = inferExtensionFromMime(chosenMime, "webm");
    } catch {
      canvasStream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
      offscreen.remove();
      throw new Error("Your browser does not support video recording export.");
    }
  }

  const trimOffsetMs = Math.max(0, mixer.trimStartMs || 0);
  const durationMs = Math.max(500, mixedBuffer.duration * 1000);
  const frameIntervalMs = Math.max(16, Math.floor(1000 / targetFps));
  const chunks: BlobPart[] = [];
  const activeRecorder = recorder;

  let rafId = 0;
  let timerId = 0;
  let finalizeTimeoutId = 0;
  let stopped = false;
  let settled = false;
  let lastProgressPct = -1;
  let lastDrawnWallMs = 0;
  let lastElapsedMs = 0;
  let lastResumeTryMs = 0;

  const wasBackdropPaused = backdropVideo ? backdropVideo.paused : true;

  const cleanupResources = () => {
    cancelAnimationFrame(rafId);
    if (timerId) window.clearInterval(timerId);
    if (finalizeTimeoutId) window.clearTimeout(finalizeTimeoutId);
    timerId = 0;
    finalizeTimeoutId = 0;
    signal.removeEventListener("abort", handleAbort);
    try {
      audioSrc.onended = null;
      audioSrc.stop();
    } catch {
      // ignore
    }
    try {
      audioSrc.disconnect();
      analyser.disconnect();
      silentGain.disconnect();
    } catch {
      // ignore
    }
    if (backdropVideo && wasBackdropPaused) {
      try {
        backdropVideo.pause();
      } catch {
        // ignore
      }
    }
    canvasStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    dest.stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    audioCtx.close().catch(() => {});
    offscreen.remove();
  };

  let rejectPromise: ((err: Error) => void) | null = null;
  let resolvePromise:
    | ((res: { blob: Blob; extension: "mp4" | "webm"; mimeType: string }) => void)
    | null = null;

  const finalizeBlob = () => {
    if (settled) return;
    settled = true;
    cleanupResources();
    if (signal.aborted) {
      rejectPromise?.(new Error("Export cancelled."));
      return;
    }
    const finalMime = activeRecorder.mimeType || chosenMime || "video/webm";
    const finalExt = inferExtensionFromMime(finalMime, chosenExt);
    const blob = new Blob(chunks, { type: finalMime });
    if (blob.size === 0) {
      rejectPromise?.(new Error("Export produced an empty file. Try WebM · 30 fps · 1080p or 720p."));
      return;
    }
    onProgress(100, "Export complete");
    resolvePromise?.({ blob, extension: finalExt, mimeType: finalMime });
  };

  const stopAll = (forceFailError?: Error) => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(rafId);
    if (timerId) {
      window.clearInterval(timerId);
      timerId = 0;
    }
    try {
      audioSrc.onended = null;
      audioSrc.stop();
    } catch {
      // ignore
    }

    if (forceFailError) {
      if (!settled) {
        settled = true;
        try {
          if (activeRecorder.state !== "inactive") activeRecorder.stop();
        } catch {
          // ignore
        }
        cleanupResources();
        rejectPromise?.(forceFailError);
      }
      return;
    }

    if (activeRecorder.state === "recording" || activeRecorder.state === "paused") {
      onProgress(99, "Finalizing video file...");
      finalizeTimeoutId = window.setTimeout(() => {
        finalizeBlob();
      }, 6000);
      try {
        activeRecorder.stop();
      } catch {
        finalizeBlob();
      }
    } else {
      finalizeBlob();
    }
  };

  const handleAbort = () => {
    stopAll(new Error("Export cancelled."));
  };

  signal.addEventListener("abort", handleAbort, { once: true });

  return new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;

    activeRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    activeRecorder.onerror = () => {
      stopAll(
        new Error(
          "Video encoder failed during recording. Try switching container to WebM and lowering resolution or FPS."
        )
      );
    };

    activeRecorder.onstop = () => {
      finalizeBlob();
    };

    if (backdropVideo) {
      try {
        backdropVideo.muted = true;
        backdropVideo.loop = true;
        backdropVideo.currentTime = trimOffsetMs / 1000;
        backdropVideo.play().catch(() => {});
      } catch {
        // ignore
      }
    }

    const drawFrameAt = (elapsedMs: number) => {
      try {
        analyser.getByteFrequencyData(spectrum);
      } catch {
        // ignore
      }
      let energy = 0;
      for (let i = 0; i < 16; i++) energy += spectrum[i];
      energy /= 16 * 255;

      try {
        renderKaraokeFrame(ctx, evenW, evenH, {
          timeMs: trimOffsetMs + Math.min(durationMs, elapsedMs),
          durationMs: instrumentalBuffer.duration * 1000,
          stanzas,
          style,
          songTitle,
          songArtist,
          backdropImage,
          backdropVideo,
          logoImage,
          branding,
          overlays,
          trackStates,
          spectrumData: spectrum,
          audioEnergy: energy,
          drawSafeGuides: false,
        });
      } catch {
        // keep recording alive
      }
    };

    drawFrameAt(0);

    try {
      activeRecorder.start(500);
    } catch {
      stopAll(
        new Error("Could not start video recording with this format. Try WebM · 30 fps · 1080p.")
      );
      return;
    }

    const audioStartCtxTime = audioCtx.currentTime + 0.05;
    const wallStartMs = performance.now() + 50;

    audioSrc.onended = () => {
      if (!stopped && !signal.aborted) {
        drawFrameAt(durationMs);
        stopAll();
      }
    };

    try {
      audioSrc.start(audioStartCtxTime);
    } catch {
      stopAll(new Error("Could not start audio playback for export."));
      return;
    }

    const getElapsedMs = (nowWall: number) => {
      const audioElapsed = Math.max(0, (audioCtx.currentTime - audioStartCtxTime) * 1000);
      const wallElapsed = Math.max(0, nowWall - wallStartMs);
      const raw = audioCtx.state === "running" && audioElapsed > 0 ? audioElapsed : wallElapsed;
      const blended = Math.max(raw, wallElapsed - 600);
      lastElapsedMs = Math.max(lastElapsedMs, blended);
      return lastElapsedMs;
    };

    const stepFrame = () => {
      if (stopped || settled || signal.aborted) return;
      const nowWall = performance.now();
      if (audioCtx.state === "suspended" && nowWall - lastResumeTryMs > 1000) {
        lastResumeTryMs = nowWall;
        audioCtx.resume().catch(() => {});
      }
      if (nowWall - lastDrawnWallMs < Math.max(12, frameIntervalMs * 0.7)) {
        return;
      }
      lastDrawnWallMs = nowWall;

      const elapsedMs = getElapsedMs(nowWall);
      drawFrameAt(elapsedMs);

      const pct = Math.min(99, Math.round(4 + (elapsedMs / Math.max(1, durationMs)) * 95));
      if (pct !== lastProgressPct) {
        lastProgressPct = pct;
        onProgress(pct, `Recording ${chosenExt.toUpperCase()} · ${evenW}×${evenH} @ ${targetFps}fps`);
      }

      if (elapsedMs >= durationMs + 150) {
        stopAll();
      }
    };

    const renderLoop = () => {
      if (stopped || settled || signal.aborted) return;
      stepFrame();
      if (!stopped && !settled && !signal.aborted) {
        rafId = requestAnimationFrame(renderLoop);
      }
    };

    timerId = window.setInterval(stepFrame, Math.max(33, frameIntervalMs));
    rafId = requestAnimationFrame(renderLoop);
  });
}

export async function exportKaraokeVideo(params: ExportJobParams): Promise<{
  blob: Blob;
  extension: "mp4" | "webm";
  mimeType: string;
}> {
  const {
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
    mixer,
    exportSettings,
    onProgress,
    signal,
    trackStates,
  } = params;

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  // Use 48kHz stereo offline mix for rock-solid AAC & Opus compatibility
  onProgress(2, "Mixing audio stems offline (48 kHz)...");
  const mixedBuffer = await renderMixedAudioBuffer(
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
    mixer,
    trackStates,
    48000
  );

  if (signal.aborted) throw new Error("Export cancelled.");

  const dims = getExportDimensions(exportSettings);
  const evenW = Math.max(480, Math.floor(dims.width / 2) * 2);
  const evenH = Math.max(480, Math.floor(dims.height / 2) * 2);
  const targetFps = Math.max(24, Math.min(60, exportSettings.fps || 30));
  const videoBps = Math.max(4, Math.min(24, exportSettings.qualityMbps || 12)) * 1_000_000;
  const audioBps = (exportSettings.audioKbps || 192) * 1000;

  // Prefer offline frame-by-frame WebCodecs (perfect CFR, 1-sec keyframes, fast-start MP4/WebM)
  if (isWebCodecsSupported()) {
    const order: Array<"mp4" | "webm"> =
      exportSettings.preferredFormat === "webm"
        ? ["webm", "mp4"]
        : ["mp4", "webm"];

    for (const container of order) {
      if (signal.aborted) throw new Error("Export cancelled.");
      try {
        const res = await exportWithWebCodecs(
          params,
          mixedBuffer,
          evenW,
          evenH,
          targetFps,
          videoBps,
          audioBps,
          container
        );
        if (res) return res;
      } catch (err) {
        if (signal.aborted || (err instanceof Error && err.message === "Export cancelled.")) {
          throw new Error("Export cancelled.");
        }
        // Try next container or fall back to MediaRecorder
      }
    }
  }

  // Fallback for browsers without WebCodecs hardware/software encoder support
  return await exportWithMediaRecorder(
    params,
    mixedBuffer,
    evenW,
    evenH,
    targetFps,
    videoBps,
    audioBps
  );
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
