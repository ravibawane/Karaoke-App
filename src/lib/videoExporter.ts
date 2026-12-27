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
  id: "webm_vp9" | "webm_vp8" | "mp4_h264" | "webm";
  label: string;
  mimeType: string;
  extension: "mp4" | "webm";
}

export function getSupportedExportFormats(): SupportedFormatOption[] {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return [{ id: "webm", label: "WebM (Browser Default)", mimeType: "video/webm", extension: "webm" }];
  }
  const list: SupportedFormatOption[] = [];
  if (MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")) {
    list.push({ id: "webm_vp9", label: "WebM · VP9 + Opus", mimeType: "video/webm;codecs=vp9,opus", extension: "webm" });
  }
  if (MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")) {
    list.push({ id: "webm_vp8", label: "WebM · VP8 + Opus", mimeType: "video/webm;codecs=vp8,opus", extension: "webm" });
  }
  if (MediaRecorder.isTypeSupported("video/mp4;codecs=avc1.42E01E,mp4a.40.2")) {
    list.push({ id: "mp4_h264", label: "MP4 · H.264 + AAC", mimeType: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", extension: "mp4" });
  } else if (MediaRecorder.isTypeSupported("video/mp4")) {
    list.push({ id: "mp4_h264", label: "MP4 (Browser Native)", mimeType: "video/mp4", extension: "mp4" });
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

/**
 * Renders the exact high-res mixed audio track offline (Instrumental + Guide Vocal % + Background Music Bed)
 * respecting trimStartMs, trimEndMs, fadeInSec, fadeOutSec, and trackStates visibility.
 */
export async function renderMixedAudioBuffer(
  instrumental: AudioBuffer,
  vocalGuide: AudioBuffer,
  bgm: AudioBuffer | null,
  mixer: MixerSettings,
  trackStates?: TrackStates
): Promise<AudioBuffer> {
  const sampleRate = instrumental.sampleRate;
  const fullDurSec = instrumental.duration;
  const trimStartSec = Math.max(0, Math.min(fullDurSec - 0.5, (mixer.trimStartMs || 0) / 1000));
  const trimEndSec =
    mixer.trimEndMs && mixer.trimEndMs > (mixer.trimStartMs || 0) + 500
      ? Math.min(fullDurSec, mixer.trimEndMs / 1000)
      : fullDurSec;
  const length = Math.max(sampleRate, Math.floor((trimEndSec - trimStartSec) * sampleRate));
  const durationSec = length / sampleRate;
  const ctx = new OfflineAudioContext(2, length, sampleRate);

  const master = ctx.createGain();
  const baseMaster = mixer.masterVolume;
  const mFadeIn = Math.max(0, mixer.fadeInSec || 0);
  const mFadeOut = Math.max(0, mixer.fadeOutSec || 0);
  if (mFadeIn > 0.05) {
    master.gain.setValueAtTime(0.0001, 0);
    master.gain.linearRampToValueAtTime(baseMaster, Math.min(durationSec, mFadeIn));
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
    const instGain = ctx.createGain();
    instGain.gain.value = mixer.instrumentalMuted || mixer.vocalSolo ? 0 : mixer.instrumentalVolume;
    const instSrc = ctx.createBufferSource();
    instSrc.buffer = instrumental;
    instSrc.connect(instGain);
    instGain.connect(master);
    instSrc.start(0, trimStartSec, durationSec);

    const vocGain = ctx.createGain();
    vocGain.gain.value = mixer.vocalSolo ? 1.0 : mixer.guideVocalPercent / 100;
    const vocSrc = ctx.createBufferSource();
    vocSrc.buffer = vocalGuide;
    vocSrc.connect(vocGain);
    vocGain.connect(master);
    vocSrc.start(0, trimStartSec, durationSec);
  }

  if (bgmTrackOn && bgm && !mixer.bgmMuted && !mixer.vocalSolo && mixer.bgmVolume > 0.001) {
    const bgmGain = ctx.createGain();
    const startSec = Math.max(0, mixer.bgmOffsetMs / 1000);
    const fadeIn = Math.max(0.01, mixer.bgmFadeInSec);
    const fadeOut = Math.max(0.01, mixer.bgmFadeOutSec);

    bgmGain.gain.setValueAtTime(0.0001, startSec);
    bgmGain.gain.linearRampToValueAtTime(mixer.bgmVolume, Math.min(durationSec, startSec + fadeIn));
    if (durationSec - fadeOut > startSec + fadeIn) {
      bgmGain.gain.setValueAtTime(mixer.bgmVolume, durationSec - fadeOut);
      bgmGain.gain.linearRampToValueAtTime(0.0001, durationSec);
    }

    const bgmSrc = ctx.createBufferSource();
    bgmSrc.buffer = bgm;
    bgmSrc.loop = mixer.bgmLoop;
    bgmSrc.connect(bgmGain);
    bgmGain.connect(master);
    if (startSec < durationSec) {
      bgmSrc.start(startSec);
      bgmSrc.stop(durationSec);
    }
  }

  return await ctx.startRendering();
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

export async function exportKaraokeVideo(params: ExportJobParams): Promise<{
  blob: Blob;
  extension: "mp4" | "webm";
  mimeType: string;
}> {
  const {
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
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

  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  onProgress(2, "Mixing audio stems offline");
  const mixedBuffer = await renderMixedAudioBuffer(
    instrumentalBuffer,
    vocalGuideBuffer,
    bgmBuffer,
    mixer,
    trackStates
  );

  if (signal.aborted) throw new Error("Export cancelled.");

  const dims = getExportDimensions(exportSettings);
  const offscreen = document.createElement("canvas");
  offscreen.width = dims.width;
  offscreen.height = dims.height;
  const ctx = offscreen.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const audioCtx = new AudioContext();
  const dest = audioCtx.createMediaStreamDestination();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.78;
  const spectrum = new Uint8Array(analyser.frequencyBinCount);

  const audioSrc = audioCtx.createBufferSource();
  audioSrc.buffer = mixedBuffer;
  audioSrc.connect(analyser);
  analyser.connect(dest);

  const canvasStream = offscreen.captureStream(exportSettings.fps);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = selectSupportedVideoMime(exportSettings.preferredFormat);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: exportSettings.qualityMbps * 1_000_000,
    audioBitsPerSecond: (exportSettings.audioKbps || 256) * 1000,
  });

  const trimOffsetMs = Math.max(0, mixer.trimStartMs || 0);
  const durationMs = mixedBuffer.duration * 1000;
  let rafId = 0;
  let finished = false;

  const stopAll = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(rafId);
    try {
      audioSrc.stop();
    } catch {
      // ignore
    }
    try {
      if (backdropVideo) backdropVideo.pause();
    } catch {
      // ignore
    }
    if (recorder.state !== "inactive") {
      recorder.stop();
    }
  };

  signal.addEventListener("abort", stopAll, { once: true });

  return new Promise<{ blob: Blob; extension: "mp4" | "webm"; mimeType: string }>(
    (resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onerror = () => {
        stopAll();
        audioCtx.close().catch(() => {});
        reject(new Error("Video encoder failed during recording."));
      };

      recorder.onstop = () => {
        signal.removeEventListener("abort", stopAll);
        audioCtx.close().catch(() => {});
        if (signal.aborted) {
          reject(new Error("Export cancelled."));
          return;
        }
        const blob = new Blob(chunks, { type: mimeType });
        onProgress(100, "Export complete");
        resolve({ blob, extension, mimeType });
      };

      if (backdropVideo) {
        try {
          backdropVideo.currentTime = trimOffsetMs / 1000;
          backdropVideo.play().catch(() => {});
        } catch {
          // ignore
        }
      }

      renderKaraokeFrame(ctx, dims.width, dims.height, {
        timeMs: trimOffsetMs,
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
        audioEnergy: 0,
        drawSafeGuides: false,
      });

      const startTime = audioCtx.currentTime + 0.08;
      recorder.start(250);
      audioSrc.start(startTime);

      const renderLoop = () => {
        if (finished || signal.aborted) return;
        const elapsedMs = Math.max(0, (audioCtx.currentTime - startTime) * 1000);
        analyser.getByteFrequencyData(spectrum);
        let energy = 0;
        for (let i = 0; i < 16; i++) energy += spectrum[i];
        energy /= 16 * 255;

        renderKaraokeFrame(ctx, dims.width, dims.height, {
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

        const pct = Math.min(99, Math.round(4 + (elapsedMs / durationMs) * 95));
        onProgress(pct, `Encoding ${dims.tag} @ ${exportSettings.fps}fps`);

        if (elapsedMs >= durationMs + 120) {
          stopAll();
        } else {
          rafId = requestAnimationFrame(renderLoop);
        }
      };

      rafId = requestAnimationFrame(renderLoop);
    }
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
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
